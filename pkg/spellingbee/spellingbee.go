// Package spellingbee implements the server-side Spelling Bee word puzzle.
// The complete answer list intentionally lives in this package and is never
// serialized into a client-facing response.
package spellingbee

import (
	"errors"
	"slices"
	"strings"
)

const (
	MinWordLength = 4
	LetterCount   = 7
	OuterCount    = 6
	Playing       = "playing"
	Finished      = "finished"
	GeniusPercent = 80
)

var (
	ErrTooShort      = errors.New("word is too short")
	ErrMissingCenter = errors.New("word must contain the center letter")
	ErrInvalidLetter = errors.New("word contains a letter outside the hive")
	ErrDuplicate     = errors.New("word has already been found")
	ErrNotInWordList = errors.New("word is not in the word list")
	ErrGameOver      = errors.New("game is already finished")
	ErrInvalidPuzzle = errors.New("invalid spelling bee puzzle")
)

type Rank struct {
	Name    string `json:"name"`
	Percent int    `json:"percent"`
}

var Ranks = []Rank{
	{Name: "Beginner", Percent: 0},
	{Name: "Good Start", Percent: 10},
	{Name: "Solid", Percent: 25},
	{Name: "Great", Percent: 45},
	{Name: "Amazing", Percent: 65},
	{Name: "Genius", Percent: GeniusPercent},
}

type Puzzle struct {
	ID     int      `json:"id"`
	Center string   `json:"center"`
	Outer  []string `json:"outer"`
	Words  []string `json:"-"`
}

// State is persisted in a GameSession. Restore rebuilds the private dictionary
// from PuzzleID so even a serialized snapshot never contains the answer list.
type State struct {
	PuzzleID int         `json:"puzzle_id"`
	Center   string      `json:"center"`
	Outer    []string    `json:"outer"`
	Words    []string    `json:"-"`
	Found    []FoundWord `json:"found"`
	Score    int         `json:"score"`
	MaxScore int         `json:"max_score"`
	Status   string      `json:"status"`
}

type FoundWord struct {
	Word    string `json:"word"`
	Score   int    `json:"score"`
	Pangram bool   `json:"pangram"`
}

type GuessResult = FoundWord

type Game struct {
	State State     `json:"-"`
	Last  FoundWord `json:"-"`
}

// PuzzleCount reports how many independently selectable daily puzzle records
// are shipped in the offline server dictionary.
func PuzzleCount() int { return len(puzzles) }

// Puzzles returns a defensive copy suitable for package-level validation tests.
func Puzzles() []Puzzle {
	out := make([]Puzzle, len(puzzles))
	for i := range puzzles {
		out[i] = clonePuzzle(puzzles[i])
	}
	return out
}

func PuzzleAt(index int) (Puzzle, error) {
	if index < 0 || index >= len(puzzles) {
		return Puzzle{}, ErrInvalidPuzzle
	}
	return clonePuzzle(puzzles[index]), nil
}

func New(seed uint64) (*Game, error) {
	if len(puzzles) == 0 {
		return nil, ErrInvalidPuzzle
	}
	return NewPuzzle(int(seed % uint64(len(puzzles))))
}

func NewPuzzle(index int) (*Game, error) {
	puzzle, err := PuzzleAt(index)
	if err != nil {
		return nil, err
	}
	maxScore := 0
	for _, word := range puzzle.Words {
		maxScore += scoreWord(word, isPangram(word, puzzle.Center, puzzle.Outer))
	}
	return &Game{State: State{
		PuzzleID: puzzle.ID, Center: puzzle.Center, Outer: puzzle.Outer,
		Words: puzzle.Words, Found: []FoundWord{}, MaxScore: maxScore, Status: Playing,
	}}, nil
}

func Restore(state State) (*Game, error) {
	if state.Status != Playing && state.Status != Finished {
		return nil, ErrInvalidPuzzle
	}
	fresh, err := NewPuzzle(state.PuzzleID)
	if err != nil || state.Center != fresh.State.Center || !slices.Equal(state.Outer, fresh.State.Outer) {
		return nil, ErrInvalidPuzzle
	}
	if state.Words != nil && !slices.Equal(state.Words, fresh.State.Words) {
		return nil, ErrInvalidPuzzle
	}
	for _, found := range state.Found {
		if err := fresh.Guess(found.Word); err != nil || fresh.Last != found {
			return nil, ErrInvalidPuzzle
		}
	}
	if fresh.State.Score != state.Score || fresh.State.MaxScore != state.MaxScore {
		return nil, ErrInvalidPuzzle
	}
	// A finished session can be explicitly settled before Genius. A playing
	// state can never contain a score that already reached Genius.
	if state.Status == Playing && fresh.State.Status != Playing {
		return nil, ErrInvalidPuzzle
	}
	fresh.State.Status = state.Status
	return fresh, nil
}

func (g *Game) FoundWords() []FoundWord {
	return slices.Clone(g.State.Found)
}

func (g *Game) Percent() int {
	if g.State.MaxScore <= 0 {
		return 0
	}
	return g.State.Score * 100 / g.State.MaxScore
}

func (g *Game) Rank() Rank {
	current := Ranks[0]
	percent := g.Percent()
	for _, rank := range Ranks {
		if percent >= rank.Percent {
			current = rank
		}
	}
	return current
}

func (g *Game) Genius() bool { return g.Percent() >= GeniusPercent }

func (g *Game) IsPangram(word string) bool {
	return isPangram(strings.ToLower(strings.TrimSpace(word)), g.State.Center, g.State.Outer)
}

func (g *Game) MissingPangrams() []string {
	found := make(map[string]bool, len(g.State.Found))
	for _, word := range g.State.Found {
		if word.Pangram {
			found[word.Word] = true
		}
	}
	missing := make([]string, 0)
	for _, word := range g.State.Words {
		if isPangram(word, g.State.Center, g.State.Outer) && !found[word] {
			missing = append(missing, word)
		}
	}
	return missing
}

// Validate checks a word without changing the game. It returns the normalized
// spelling, score, and pangram marker when valid.
func (g *Game) Validate(raw string) (FoundWord, error) {
	if g.State.Status != Playing {
		return FoundWord{}, ErrGameOver
	}
	word := strings.TrimSpace(raw)
	if len(word) < MinWordLength {
		return FoundWord{}, ErrTooShort
	}
	for _, r := range word {
		if (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') {
			return FoundWord{}, ErrInvalidLetter
		}
	}
	word = strings.ToLower(word)
	letters := make(map[byte]bool, LetterCount)
	letters[g.State.Center[0]] = true
	for _, outer := range g.State.Outer {
		letters[outer[0]] = true
	}
	for i := 0; i < len(word); i++ {
		if !letters[word[i]] {
			return FoundWord{}, ErrInvalidLetter
		}
	}
	if !strings.Contains(word, g.State.Center) {
		return FoundWord{}, ErrMissingCenter
	}
	for _, found := range g.State.Found {
		if found.Word == word {
			return FoundWord{}, ErrDuplicate
		}
	}
	if !slices.Contains(g.State.Words, word) {
		return FoundWord{}, ErrNotInWordList
	}
	pangram := isPangram(word, g.State.Center, g.State.Outer)
	return FoundWord{Word: word, Score: scoreWord(word, pangram), Pangram: pangram}, nil
}

// Guess validates and records a word. The accepted result is available in Last
// and in the state's Found list, allowing callers to use the old error-only
// Guess convention while still displaying scoring details.
func (g *Game) Guess(raw string) error {
	result, err := g.Validate(raw)
	if err != nil {
		return err
	}
	g.Last = result
	g.State.Found = append(g.State.Found, result)
	g.State.Score += result.Score
	if g.Genius() {
		g.State.Status = Finished
	}
	return nil
}

func (g *Game) Finish() error {
	if g.State.Status == Finished {
		return nil
	}
	g.State.Status = Finished
	return nil
}

func scoreWord(word string, pangram bool) int {
	if len(word) == MinWordLength {
		return 1
	}
	if pangram {
		return len(word) + 7
	}
	return len(word)
}

func isPangram(word, center string, outer []string) bool {
	letters := make(map[byte]bool, LetterCount)
	for i := 0; i < len(word); i++ {
		letters[word[i]] = true
	}
	if !letters[center[0]] {
		return false
	}
	for _, outerLetter := range outer {
		if !letters[outerLetter[0]] {
			return false
		}
	}
	return len(letters) == LetterCount
}

func clonePuzzle(p Puzzle) Puzzle {
	p.Outer = slices.Clone(p.Outer)
	p.Words = slices.Clone(p.Words)
	return p
}

// The curated records contain common words and a full-hive pangram each.
// Keeping this table here, rather than in JavaScript, prevents the complete
// answer list from entering the frontend bundle.
var puzzles = []Puzzle{
	{ID: 0, Center: "e", Outer: []string{"a", "c", "m", "p", "r", "s"}, Words: []string{"acre", "acres", "apace", "areas", "camper", "campers", "caper", "care", "cares", "cases", "cease", "cream", "creep", "erase", "escape", "paper", "peace", "pears", "peeps", "peers", "press", "race", "races", "rare", "scare", "scrape", "seems", "smear", "space", "spare", "spear"}},
	{ID: 1, Center: "a", Outer: []string{"c", "d", "e", "m", "p", "r"}, Words: []string{"acre", "added", "adder", "apace", "arcade", "armed", "camper", "caper", "capped", "care", "cared", "cedar", "cramped", "cream", "damped", "decade", "drape", "dread", "dream", "madam", "mamma", "paced", "paper", "parade", "peace", "race", "raced", "radar", "rare"}},
	{ID: 2, Center: "e", Outer: []string{"a", "b", "c", "k", "l", "r"}, Words: []string{"abler", "acre", "baker", "baler", "barrel", "beaker", "bearer", "belle", "blacker", "bleak", "bleaker", "brace", "brake", "break", "cable", "care", "cell", "cereal", "clear", "clearer", "clerk", "cracker", "creek", "label", "lace", "race", "rare", "real", "rebel", "reel"}},
	{ID: 3, Center: "e", Outer: []string{"a", "b", "l", "r", "v", "y"}, Words: []string{"abbey", "able", "alley", "baler", "barely", "barley", "beaver", "belle", "belly", "berry", "beryl", "bevel", "brave", "bravely", "braver", "early", "every", "label", "layer", "leave", "level", "rare", "real", "really", "rebel", "reel", "relay", "yearly"}},
	{ID: 4, Center: "e", Outer: []string{"a", "c", "d", "g", "h", "r"}, Words: []string{"ache", "ached", "acre", "adage", "added", "adder", "agree", "ahead", "care", "cared", "cedar", "charge", "charged", "charger", "cheer", "degree", "dread", "each", "eager", "grace", "grade", "greed", "hear", "heard", "hedge", "here", "race", "raced", "rare", "reach", "reader", "reared"}},
	{ID: 5, Center: "a", Outer: []string{"c", "e", "h", "p", "r", "t"}, Words: []string{"ache", "acre", "apace", "apart", "caper", "carat", "care", "caret", "catch", "cater", "chapter", "chart", "cheap", "cheat", "crate", "each", "earth", "hatch", "hear", "heart", "paper", "patch", "peace", "peach", "race", "rare", "reach", "react", "teach", "trace", "treat"}},
	{ID: 6, Center: "e", Outer: []string{"a", "b", "c", "l", "m", "r"}, Words: []string{"abeam", "acre", "amber", "amble", "baler", "barrel", "beamer", "belle", "blame", "brace", "cable", "calmer", "camel", "care", "cell", "cereal", "clamber", "clear", "clearer", "cream", "ember", "label", "lace", "marble", "race", "ramble", "rare", "real", "rebel", "recall", "reel"}},
	{ID: 7, Center: "e", Outer: []string{"a", "c", "n", "r", "s", "v"}, Words: []string{"acne", "acre", "acres", "areas", "arena", "cane", "canes", "care", "cares", "carve", "cases", "caves", "cease", "crane", "crave", "cravens", "earn", "earns", "erase", "near", "nerve", "never", "race", "races", "rare", "raven", "saves", "scene", "sense", "serve", "seven", "sever", "snare", "vases", "verse"}},
	{ID: 8, Center: "a", Outer: []string{"c", "d", "e", "f", "r", "t"}, Words: []string{"acre", "acted", "added", "adder", "after", "cadet", "carat", "care", "cared", "caret", "cater", "cedar", "craft", "crafted", "crate", "dated", "draft", "dread", "face", "faced", "facet", "fare", "fear", "race", "raced", "radar", "rare", "rated", "react", "trace", "trade", "tread", "treat"}},
	{ID: 9, Center: "e", Outer: []string{"a", "c", "d", "n", "r", "s"}, Words: []string{"acne", "acre", "acres", "added", "adder", "areas", "arena", "cane", "canes", "care", "cared", "cares", "cases", "cease", "cedar", "crane", "dance", "dancers", "deeds", "dense", "dread", "dress", "earn", "earns", "eased", "ended", "erase", "near", "needs", "race", "raced", "races", "rare", "reads", "scene", "seeds", "sends", "sense", "snare"}},
	{ID: 10, Center: "s", Outer: []string{"a", "d", "e", "i", "l", "t"}, Words: []string{"aides", "aisle", "alias", "aside", "asset", "atlas", "dales", "dates", "deals", "deeds", "details", "dials", "diets", "eased", "easel", "ideas", "lasts", "leads", "lease", "least", "lists", "sails", "salad", "sales", "salsa", "salts", "seats", "seeds", "sells", "sides", "sites", "slate", "slide", "state", "steel", "still", "tails", "taste", "tells", "tests", "tides"}},
	{ID: 11, Center: "e", Outer: []string{"d", "f", "i", "n", "r", "s"}, Words: []string{"deeds", "dense", "diner", "dress", "dried", "drier", "eerie", "ended", "feeds", "ferns", "finer", "fires", "friends", "fries", "inner", "needs", "refer", "resin", "rider", "rides", "rinse", "risen", "rises", "seeds", "sends", "sense", "sides"}},
	{ID: 12, Center: "e", Outer: []string{"a", "g", "n", "r", "s", "t"}, Words: []string{"agate", "agent", "agree", "anger", "areas", "arena", "asset", "eager", "earn", "earns", "eaten", "enter", "erase", "garnets", "gates", "gears", "geese", "great", "green", "greet", "near", "nests", "range", "rare", "rates", "rents", "reset", "rests", "seats", "sense", "snare", "stage", "stare", "state", "steer", "taste", "tears", "tense", "tents", "tests", "treat", "trees"}},
	{ID: 13, Center: "r", Outer: []string{"a", "d", "e", "g", "i", "n"}, Words: []string{"adder", "agree", "aider", "aired", "anger", "arena", "diner", "drain", "dread", "dried", "drier", "eager", "earn", "eerie", "grade", "grain", "grained", "grand", "greed", "green", "grind", "inner", "near", "radar", "range", "rare", "rider", "rigid"}},
	{ID: 14, Center: "r", Outer: []string{"a", "e", "g", "i", "n", "t"}, Words: []string{"agree", "anger", "arena", "eager", "earn", "eater", "eerie", "enter", "errant", "grain", "granite", "grant", "grater", "great", "greater", "green", "greet", "inner", "irate", "near", "range", "rare", "rating", "tiger", "train", "trainer", "treat"}},
	{ID: 15, Center: "e", Outer: []string{"a", "h", "m", "p", "r", "s"}, Words: []string{"areas", "ashes", "erase", "hampers", "hear", "hears", "here", "paper", "pears", "peeps", "peers", "phase", "phrase", "press", "rare", "reshape", "seems", "shape", "share", "shear", "sheep", "sheer", "smear", "spare", "spear", "sphere"}},
	{ID: 16, Center: "e", Outer: []string{"a", "g", "h", "n", "r", "s"}, Words: []string{"agree", "anger", "areas", "arena", "ashen", "ashes", "eager", "earn", "earns", "erase", "gears", "geese", "green", "hanger", "hangers", "hear", "hears", "here", "near", "range", "rare", "rehearse", "sense", "share", "shares", "shear", "sheer", "snare"}},
	{ID: 17, Center: "e", Outer: []string{"a", "h", "r", "s", "t", "v"}, Words: []string{"areas", "ashes", "asset", "avert", "earth", "erase", "harvest", "haste", "hates", "hear", "hears", "heart", "heats", "here", "rare", "rates", "reset", "rests", "saves", "seats", "serve", "sever", "share", "shear", "sheer", "sheet", "stare", "state", "steer", "taste", "tears", "teeth", "tests", "there", "these", "three", "treat", "trees", "vases", "verse"}},
	{ID: 18, Center: "a", Outer: []string{"b", "e", "l", "m", "r", "s"}, Words: []string{"abase", "abeam", "alarm", "amass", "amber", "amble", "areas", "baler", "balls", "balsa", "bares", "basal", "bases", "beams", "bears", "blame", "brass", "easel", "erase", "label", "laser", "lease", "llama", "malls", "mamma", "marbles", "meals", "rare", "real", "sales", "salsa", "small"}},
	{ID: 19, Center: "s", Outer: []string{"a", "e", "m", "r", "t", "y"}, Words: []string{"amass", "areas", "assay", "asset", "erase", "essay", "mastery", "meets", "rates", "reset", "rests", "sassy", "seats", "seems", "smart", "stare", "stars", "start", "state", "stays", "steam", "steer", "stems", "taste", "tasty", "teams", "tears", "terms", "tests", "trees", "tryst", "years", "yeast"}},
	{ID: 20, Center: "e", Outer: []string{"a", "n", "r", "s", "t", "u"}, Words: []string{"areas", "arena", "asset", "earn", "earns", "eaten", "enter", "erase", "natures", "near", "nests", "nurse", "rare", "rates", "rents", "reset", "rests", "seats", "sense", "snare", "stare", "state", "steer", "taste", "tears", "tense", "tents", "tests", "treat", "trees", "users"}},
	{ID: 21, Center: "e", Outer: []string{"a", "n", "p", "r", "s", "t"}, Words: []string{"areas", "arena", "asset", "earn", "earns", "eaten", "enter", "erase", "near", "nests", "paper", "parents", "pears", "peeps", "peers", "press", "rare", "rates", "rents", "reset", "rests", "seats", "sense", "snare", "spare", "spent", "stare", "state", "steep", "steer", "steps", "taste", "tears", "tense", "tents", "tests", "treat", "trees"}},
	{ID: 22, Center: "s", Outer: []string{"a", "e", "i", "p", "r", "t"}, Words: []string{"areas", "arise", "asset", "erase", "pairs", "parties", "parts", "pasta", "pears", "peeps", "peers", "pipes", "press", "raise", "rates", "reset", "rests", "rises", "seats", "sites", "spare", "stair", "stare", "stars", "start", "state", "steep", "steer", "steps", "strip", "taste", "tears", "tests", "trees", "tries", "trips"}},
	{ID: 23, Center: "s", Outer: []string{"a", "e", "p", "r", "t", "u"}, Words: []string{"areas", "asset", "erase", "parts", "pasta", "pasture", "pause", "pears", "peeps", "peers", "press", "purse", "rates", "reset", "rests", "seats", "setup", "spare", "stare", "stars", "start", "state", "steep", "steer", "steps", "taste", "tears", "tests", "trees", "trust", "upset", "users"}},
}
