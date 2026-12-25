package wordle

import (
	"slices"
	"strings"
)

// 三组词独立维护，经典词优先选用日常事物、动作和常见描述。
// 启动时合并一次，选词和查词共用排序、无重复的词表。
var (
	targetWords  = slices.Concat(classicWords, advancedWords)
	allowedWords = slices.Concat(targetWords, extraGuesses)
)

func init() {
	slices.Sort(targetWords)
	slices.Sort(allowedWords)
}

var classicWords = strings.Fields(`
about above acorn actor admit adopt adult after again agent agree ahead aimed aisle alarm album
alert alien alike alive allow alone along aloud among angel angle angry ankle apart apple apply
apron argue armor arrow aside atlas attic audio avoid awake award aware awful bacon badge badly
bagel baker balls banks basic batch beach beans beard bears beast began begin begun belly below
bench berry bikes bills birds birth black blade blame blank blind block blood bloom board boats
books boost boots bored boxes brain brave bread break brick bride brief bring broad broke broom
brown brush build built bulbs bunch buyer cabin cable cakes camel candy cards carry catch cause
cents chain chair chalk charm chart chase cheap check cheek cheer chess chest chief child chili
chips class clean clear clerk click climb clock close cloth cloud clown coach coast coats coins
color comes cooks coral couch could count court cover craft crash crazy cream crime crops cross
crowd crown curly curry cycle daily dairy daisy dance death delay depth diary dirty doing doors
doubt dough dozen drawn dream dress drink drive drums ducks eagle early earth eight email empty
enemy enjoy enter equal error event every exact exist extra faces fairy faith false farms fault
favor feels fetch field fifth fifty fight files final fires first flame flash float floor flour
focus foods force forks forms forty found frame fresh fries front fruit funny games ghost giant
gifts girls given glass globe glove goals going grade grand grape graph grass great green group
grown guard guess guest guide habit hands happy heart heavy hello helps hills honey horse hotel
hours house human hurry ideas image index inner input issue jeans jelly judge juice kinds knife
knock known label labor lamps large later laugh learn least leave lemon level light limit lines
lives local looks loved loves lucky lunch magic major makes mango match maths maybe means meant
medal media melon metal might miles model money month motor mouse mouth movie music names needs
never night noise north notes novel nurse ocean offer often olive onion order other owner pages
paint panda pants paper parks parts party pasta peace peach pearl pears phase phone photo piano
piece pizza place plane plant plate plays point pound power press price print prize proof proud
puppy queen quick quiet quite radio rainy raise range reach ready reply right river roads roast
rocks rooms roses round route ruler rules salad sauce scale scarf scene score seems sense serve
seven shape share shark sharp sheep sheet shelf ships shirt shoes shops short shout shows sight
since skill skirt sleep slice small smart smile smoke snack snake socks solid songs sorry sound
south space speak speed spell spend spice spoon sport stage stand stars start state steak steam
still stone store storm story study style sugar sunny sushi sweet table tails takes talks teach
teams teeth thank their there these thing think third those three throw tiger times tired toast
today tools tooth total touch tough towel tower track trade train treat trees trial truck trust
truth twice uncle under union until usual value video visit voice walls wants watch water waves
weeks whale wheel where which while white whole wings woman words works world worry write wrong
years young zebra
`)

var advancedWords = strings.Fields(`
aback abash abbey abide abode abyss acrid acted acute adage adapt adept admin adore adorn afire
agile aging aglow agony algae alibi align alley allot alloy aloft aloof altar alter amaze amber
amend ample amuse anger antic arbor arena arise armed aroma array ashen asset audit await axiom
azure baked balmy banjo barge basil basin basis bathe baton bayou beech bingo birch bison bland
blast blaze bleak bleed blend bless blink bliss blown blush boast bones bonus booth bound boxer
braid brake brand brass bravo breed brisk brook buddy buggy bully bunny burst canal canoe canon
cargo carol carve cater cedar cello chant chaos chick chill choir chord chose chuck cider cigar
cinch civic civil claim cliff cloak clone clove cocoa comic comma cough crane creek creep crest
crisp crude cruel crush curve dealt debit debug debut decal decay delta denim dense devil digit
dimly diner disco ditch dizzy dodge donor donut draft drain dread dried drill drown dryer dusty
dwarf eager elbow elder elect elite enact ended entry erase essay ethic evade excel exile expel
fable facet faint fancy fatal feast fence ferry fever fewer fixed flask fleet flesh flick fling
flood fluid foggy forge forth frost gamer geese glare glide gloom glory goose grace grain grant
grasp grave gravy greed greet grief grill grime grind hardy harsh haste hedge hilly hobby honor
humid humor ideal imply ivory joint juicy kiosk kneel knees koala laser latch layer lease linen
liver lobby logic loose lover lower lunar maker maple march mayor mercy merit metro minor mixed
moral mount muddy nerve noble opera orbit organ otter outer panel panic penny pilot pitch plain
plaza poker polar pride prime pulse punch purse query quote radar rally ranch ratio raven react
refer relax relay renew resin robin robot rocky roots rough royal rugby sales salsa sandy scary
scent scope shade shake shell shift shine shock shore silly skull slate slide slope snail solar
solve spare split spoke staff stare steel stick stool suite taste theme thumb tight trash tread
trend tulip twist unite upset valid virus voter wafer waist waste whose winds witty woods worse
worst worth yeast youth
`)

var extraGuesses = strings.Fields(`
abase abate abbot abeam abhor abled abuse abuzz ached aches acids acing acres added adder addle
adieu adobe aegis affix afoul agate aided aider aides aired alias allay alpha amass amble amino
amiss amply anime anise annex annoy anvil apace aptly areas arose arson ascot ashes asked askew
assay atoms aunts autos avail avert awoke axial axles backs baggy bails baits bakes baled baler
balsa banal bands bares barns baron basal based bases baths bawls beads beady beaks beams beats
beeps beers beets begat begot being belle bells belts bends berth beryl beset bests bevel biker
binds binge bites bloat blobs blows blues bluff blunt bobby boils bolts bombs bonds boned bongo
bossy botch bowls boxed brace brash brawl brawn brews bribe brine brink briny broil broth brunt
brute bugle bulky bumps burly burns burnt buses bytes cabby cacao cadet cages cagey cairn calls
calms cameo camps canes caper carat cared cares caret carts cases catty caves cease cells chasm
chats cheat chefs chime chins chirp chive choke chunk clamp clams clasp claws cleat cleft cling
clips clout clubs coals cobra codes coils colds combs comet conch cones cools corns costs coyly
crabs crate crave crews cried croak crows cubed cubes cuffs cures curls daddy dales dated dates
daunt dawns deals decks decoy deeds deeps deity demon derby desks dials diets dimes diode docks
downs drank drape draws drier drone drops drove drunk dunes dusts dying earns eased easel eaten
ebony edges eerie eject embed ember erupt evoke exams faced facts fails fairs falls fasts fears
feeds ferns fiber fiery filed fills films finds finer firms fists fixer flags flake flank flare
flats fleas flier flock flora floss flows flush flute foams foamy folds fools foots forts foxes
foyer frogs froze fuels fully funds fuzzy gains gates gauge gazed gears gecko giddy girth gives
gland gleam glean glows glued glues gnash goats golds goods goofs gowns grabs greys grimy grins
grips groan grove growl grows gruff guild hairs halls handy hangs hatch hated hates haunt havoc
heads heard hears heats heels herbs herds hides hinge hints hired hitch holds holes homes hooks
hoped hopes horns hound hurts irate irons items jacks jaded jewel joins joked jokes jolly jumbo
jumps karma kayak keeps kicks kings kites knead knobs knots knows lakes lands lanes lasts lawns
leads leaks leans leant leaps leapt leash lifts liked likes links lions lists lived llama loads
loafs loans locks lodge loops lorry loyal lucid lungs lying magma maids mails malls mamma manic
marks marry meals meets merry meter micro milks mills mimic minds mines mints minus misty modal
moist moons moose motel moved moves nails named necks nests ninth nodes noses notch noted occur
oddly opens optic orcas ought ounce ovens owned paced packs pairs parry patch paths pause peaks
pedal peeps peers peony picks piles pines pipes pixel plaid plans plots plume poems poise pools
ports posts pours prior prism prone prove pulls pumps queue quota raced races rains ranks rapid
rated rates razor reads rebel regal rents repay repel reset rests rhino rhyme rider rides rifle
rigid rings rinse risen rises risks rival rodeo rogue roles rolls roofs rotor rouge rover ruled
rusty sails salts salty sassy satin saved saves savvy seats seeds seeks sells sends serum setup
sever sewer shaft shear sheer shiny shone shoot shown sides signs sings sinks sites sixth sized
skins sleek slept sling slips sloth smell snare snows sorts spade spark spent spike spill spray
squad stack stair stamp stays steep steer stems steps sting stole stops stove strip suits surge
swear sweep swift swims sword syrup taken tango tasks tasty tears tells tends tense tents terms
tests texts thick thief thigh thorn threw tides token tones tonic torch tours towns trace trail
tribe trick tried tries trips troop trout truly trump trunk tryst turns twins tying types ultra
units upper urban users using vague vases venom venue verse views viral vital vivid vocal voted
votes vowel walks waved wears weary weave weird wheat widen width wines wiped wired women woody
wound wrist wrote yacht yards yield zones
`)
