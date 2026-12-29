package wendao

import (
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/require"
)

const (
	benchNow = 1767268800
	benchDay = "2026-01-01"
)

// 固定进度、装备和收据，所有基准共用同一份经存档读回的状态。
func benchmarkSave(t testing.TB) *Save {
	t.Helper()
	s := NewSect(42, benchNow)
	for _, key := range BuildingOrder {
		s.Buildings[key] = min(6, MaxBuildingLevel)
	}
	for len(s.Disciples) < s.Cap() {
		s.addDisciple(s.newCandidate(), benchNow)
	}
	h, err := NewHero("warrior", benchNow)
	require.NoError(t, err)
	h.Realm, h.Layer = 4, 6
	h.Cave[RoomDen], h.Cave[RoomSpring], h.Cave[RoomQuiet] = 6, 5, 4
	for i := range MeridianSpecs {
		h.Meridians[MeridianSpecs[i].Id] = 2
	}
	for i := range JourneyNodes {
		if JourneyNodes[i].Chapter <= h.Realm {
			h.Nodes[JourneyNodes[i].Id] = &NodeRecord{Clears: 1, Last: benchNow - 3600}
		}
	}
	for i, kind := range BeastKinds[:3] {
		h.Beasts = append(h.Beasts, &Beast{Id: i + 1, Kind: kind, Aptitude: 3, Level: 10, Stage: 1})
	}
	h.BeastOut = 1
	for i := range min(MaxGearBag, 24) {
		slot := EquipSlots[i%len(EquipSlots)]
		g := rollGear(&s.Rng, slot, h.Realm, i%EquipQualities)
		g.Id = i + 1
		h.GearBag = append(h.GearBag, g)
		h.Equipped[slot] = g.Id
	}
	save := &Save{Hero: h, Sect: s, Seen: benchNow}
	for i := range ReceiptKeep {
		id := "request-" + strconv.Itoa(i)
		sum, err := RequestSum(id)
		require.NoError(t, err)
		require.NoError(t, save.Admit(id, sum, benchNow-ReceiptKeep+int64(i)))
	}
	data, err := save.Encode()
	require.NoError(t, err)
	save, err = ParseSave(data)
	require.NoError(t, err)
	return save
}

func BenchmarkParseAndEncodeSave(b *testing.B) {
	data, err := benchmarkSave(b).Encode()
	require.NoError(b, err)
	b.ReportAllocs()
	b.SetBytes(int64(len(data)))
	for b.Loop() {
		save, err := ParseSave(data)
		if err != nil {
			b.Fatal(err)
		}
		if _, err := save.Encode(); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkHeroView(b *testing.B) {
	save := benchmarkSave(b)
	b.ReportAllocs()
	for b.Loop() {
		save.Hero.View(save.Sect, benchNow, benchDay)
	}
}

func BenchmarkSectView(b *testing.B) {
	save := benchmarkSave(b)
	b.ReportAllocs()
	for b.Loop() {
		save.Sect.View(benchNow)
	}
}

func BenchmarkAgenda(b *testing.B) {
	save := benchmarkSave(b)
	b.ReportAllocs()
	for b.Loop() {
		save.Agenda(benchNow, benchDay)
	}
}

func BenchmarkDaoCardRankFromSave(b *testing.B) {
	save := benchmarkSave(b)
	week, _ := WeekOf(benchDay)
	b.ReportAllocs()
	for b.Loop() {
		DaoCardRankFromSave(save, week)
	}
}

func BenchmarkTournamentView(b *testing.B) {
	s := benchmarkSave(b).Sect
	team := make([]int, TeamSize)
	for i := range team {
		team[i] = s.Disciples[i].Id
	}
	tournament, err := NewTournament(42, s, team, benchNow)
	require.NoError(b, err)
	b.ReportAllocs()
	for b.Loop() {
		tournament.View()
	}
}

func BenchmarkAdmitFullHistory(b *testing.B) {
	save := benchmarkSave(b)
	next := "next"
	b.ReportAllocs()
	for b.Loop() {
		// 请求按存档顺序循环，重用已经移出窗口的编号。
		id := save.Receipts[0].Id
		if err := save.Admit(next, "sum", benchNow); err != nil {
			b.Fatal(err)
		}
		next = id
	}
}

// 固定同一玩家、日期和已知正确解。结算包含读写存档和签名，归档重放从满窗口淘汰第一张收据。
func BenchmarkDailySeals(b *testing.B) {
	for _, game := range []struct {
		name    string
		fixture func(testing.TB)
		view    func(*Save) bool
		apply   func(*Save) error
	}{
		{
			"LanternHall", lanternHallFixture,
			func(s *Save) bool { return s.LanternHallViewForDay(42, relicNow, relicDay) != nil },
			func(s *Save) error {
				a := LanternHallAction{"first", relicDay, lanternHallTestGrid(8340)}
				_, _, err := s.ApplyLanternHall(a, 42, relicNow, relicDay)
				return err
			},
		},
		{
			"LotusBalance", lotusBalanceFixture,
			func(s *Save) bool { return s.LotusBalanceViewForDay(42, relicNow, relicDay) != nil },
			func(s *Save) error {
				a := LotusBalanceAction{"first", relicDay, lotusBalanceTestGrid(42300)}
				_, _, err := s.ApplyLotusBalance(a, 42, relicNow, relicDay)
				return err
			},
		},
		{
			"RuneSum", runeSumFixture,
			func(s *Save) bool { return s.RuneSumViewForDay(42, relicNow, relicDay) != nil },
			func(s *Save) error {
				a := RuneSumAction{"first", relicDay, runeSumTestGrid("1243231434214132")}
				_, _, err := s.ApplyRuneSum(a, 42, relicNow, relicDay)
				return err
			},
		},
		{
			"PeakSight", peakSightFixture,
			func(s *Save) bool { return s.PeakSightViewForDay(42, relicNow, relicDay) != nil },
			func(s *Save) error {
				a := PeakSightAction{"first", relicDay, peakSightToday}
				_, _, err := s.ApplyPeakSight(a, 42, relicNow, relicDay)
				return err
			},
		},
	} {
		b.Run(game.name, func(b *testing.B) {
			game.fixture(b)
			save := &Save{Sect: NewSect(5, relicNow)}
			_, err := save.HeroApply(HeroAction{Type: "create", Class: dungeon.ClassWarrior}, relicNow, relicDay, 0)
			require.NoError(b, err)
			raw, err := save.Encode()
			require.NoError(b, err)
			b.Run("View", func(b *testing.B) {
				for b.Loop() {
					if !game.view(save) {
						b.Fatal("missing daily board")
					}
				}
			})
			b.Run("Settle", func(b *testing.B) {
				for b.Loop() {
					if _, err := UpdateSave(raw, game.apply); err != nil {
						b.Fatal(err)
					}
				}
			})
			require.NoError(b, game.apply(save))
			for i := range ReceiptKeep - 1 {
				require.NoError(b, save.Admit(strconv.Itoa(i), "other", relicNow))
			}
			full, err := save.Encode()
			require.NoError(b, err)
			b.Run("ArchiveReplay", func(b *testing.B) {
				for b.Loop() {
					s, err := ParseSave(full)
					if err != nil {
						b.Fatal(err)
					}
					if err := s.Admit("next", "other", relicNow); err != nil {
						b.Fatal(err)
					}
					if err := game.apply(s); err != ErrReplayed {
						b.Fatalf("expected archived replay, got %v", err)
					}
				}
			})
		})
	}
}
