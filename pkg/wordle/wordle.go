// Package wordle implements a six-turn English word puzzle.
package wordle

import (
	"errors"
	"slices"
	"strings"
)

const (
	WordLength = 5
	MaxGuesses = 6
	Classic    = 1
	Advanced   = 2
	Hard       = 3

	Absent  = 0
	Present = 1
	Correct = 2

	Playing = "playing"
	Won     = "won"
	Lost    = "lost"
)

var (
	ErrDifficulty = errors.New("invalid difficulty")
	ErrWord       = errors.New("enter a five-letter English word from the dictionary")
	ErrGreen      = errors.New("keep each green letter in its position")
	ErrPresent    = errors.New("reuse every revealed letter, including repeated letters")
	ErrOver       = errors.New("round is over")
)

type Guess struct {
	Word     string          `json:"word"`
	Feedback [WordLength]int `json:"feedback"`
}

// State 只用于服务端存档。固定本局答案，避免添加新词时改变未完局的题目。
type State struct {
	Difficulty int      `json:"difficulty"`
	Answer     string   `json:"answer"`
	Words      []string `json:"words"`
}

type Game struct {
	State    State          `json:"-"`
	Guesses  []Guess        `json:"guesses"`
	Keyboard map[string]int `json:"keyboard"`
	Status   string         `json:"status"`
}

func New(difficulty int, seed uint64) (*Game, error) {
	pool := targetWords
	if difficulty == Classic {
		pool = classicWords
	}
	return Restore(State{Difficulty: difficulty, Answer: pool[seed%uint64(len(pool))]})
}

// Restore 最多重放六步，颜色、键盘和胜负都从服务端记录推导。
func Restore(state State) (*Game, error) {
	if state.Difficulty < Classic || state.Difficulty > Hard {
		return nil, ErrDifficulty
	}
	if _, ok := slices.BinarySearch(targetWords, state.Answer); !ok {
		return nil, ErrWord
	}
	if len(state.Words) > MaxGuesses {
		return nil, ErrOver
	}
	g := &Game{
		State:   State{Difficulty: state.Difficulty, Answer: state.Answer},
		Guesses: []Guess{}, Keyboard: make(map[string]int), Status: Playing,
	}
	for _, word := range state.Words {
		if err := g.Guess(word); err != nil {
			return nil, err
		}
	}
	return g, nil
}

func IsAllowed(word string) bool {
	_, ok := slices.BinarySearch(allowedWords, word)
	return ok
}

// 只统计没有命中原位的答案字母，再按猜词顺序分配黄色名额。
func score(answer, word string) [WordLength]int {
	var feedback [WordLength]int
	var remaining [26]int
	for i := range WordLength {
		if word[i] == answer[i] {
			feedback[i] = Correct
		} else {
			remaining[answer[i]-'a']++
		}
	}
	for i := range WordLength {
		key := word[i] - 'a'
		if feedback[i] != Correct && remaining[key] > 0 {
			feedback[i] = Present
			remaining[key]--
		}
	}
	return feedback
}

// 每行独立检查数量下限，相当于取历次下限的最大值。同一个绿格在多行出现仍然只算一次。
func (g *Game) checkHints(word string) error {
	var counts [26]int
	for i := range WordLength {
		counts[word[i]-'a']++
	}
	for _, guess := range g.Guesses {
		left := counts
		for i, mark := range guess.Feedback {
			if mark == Correct && word[i] != guess.Word[i] {
				return ErrGreen
			}
			if mark != Absent {
				left[guess.Word[i]-'a']--
			}
		}
		for _, count := range left {
			if count < 0 {
				return ErrPresent
			}
		}
	}
	return nil
}

func (g *Game) Guess(word string) error {
	if g.Status != Playing {
		return ErrOver
	}
	if len(word) != WordLength {
		return ErrWord
	}
	for i := range WordLength {
		c := word[i]
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z') {
			return ErrWord
		}
	}
	word = strings.ToLower(word)
	if !IsAllowed(word) {
		return ErrWord
	}
	if g.State.Difficulty == Hard {
		if err := g.checkHints(word); err != nil {
			return err
		}
	}
	feedback := score(g.State.Answer, word)
	g.State.Words = append(g.State.Words, word)
	g.Guesses = append(g.Guesses, Guess{Word: word, Feedback: feedback})
	for i, mark := range feedback {
		key := word[i : i+1]
		g.Keyboard[key] = max(g.Keyboard[key], mark)
	}
	if word == g.State.Answer {
		g.Status = Won
	} else if len(g.Guesses) == MaxGuesses {
		g.Status = Lost
	}
	return nil
}
