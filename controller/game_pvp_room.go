package controller

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

// pvpRoomParticipants 批量读出房间的座位和昵称，列表查询不随房间数逐条查库。
func pvpRoomParticipants(rooms []*model.GameRoom) (map[int][]model.GameRoomSeat, map[int]string, error) {
	ids := make([]int, 0, len(rooms))
	for _, room := range rooms {
		ids = append(ids, room.Id)
	}
	seats, err := model.GetGameRoomSeats(ids)
	if err != nil {
		return nil, nil, err
	}
	users := make([]int, 0, len(rooms)*2)
	for _, members := range seats {
		for _, member := range members {
			users = append(users, member.UserId)
		}
	}
	names, err := model.GetGameDisplayNames(users)
	return seats, names, err
}

// pvpRoomMembers 是房间里的玩家：座位、昵称、结算后的输赢与胜负，以及是否在托管。
func pvpRoomMembers(room *model.GameRoom, seats []model.GameRoomSeat, names map[int]string) []gin.H {
	members := make([]gin.H, 0, len(seats))
	for _, seat := range seats {
		members = append(members, gin.H{
			"seat": seat.Seat, "user_id": seat.UserId, "name": names[seat.UserId], "net": seat.Net, "result": seat.Result,
			"auto": room.AutoSeats&(1<<seat.Seat) != 0,
		})
	}
	return members
}

// pvpRoomView 是房间给 viewer 看的样子：对手还没公开的信息由引擎隐藏，私密房间的邀请码只给房主。
func pvpRoomView(room *model.GameRoom, viewer int) (gin.H, error) {
	seats, names, err := pvpRoomParticipants([]*model.GameRoom{room})
	if err != nil {
		return nil, err
	}
	seat := -1
	for _, member := range seats[room.Id] {
		if member.UserId == viewer {
			seat = member.Seat
		}
	}
	members := pvpRoomMembers(room, seats[room.Id], names)
	view := gin.H{
		"id":           room.Id,
		"game":         room.Game,
		"status":       room.Status,
		"stake":        room.Stake,
		"escrow":       room.Escrow,
		"seats":        room.Seats,
		"player_count": room.Players,
		"locked":       room.Locked(),
		"private":      room.Private,
		"version":      room.Version,
		"seat":         seat,
		"members":      members,
		"host_id":      room.HostId,
		"to_move":      room.ToMove,
		"deadline":     room.Deadline,
		"server_time":  common.GetTimestamp(),
		"move_seconds": room.MoveSeconds,
		"auto_seats":   room.AutoSeats,
		"ready_seats":  room.ReadySeats,
		"ready_pending": room.IsReadyPending(),
		"rake_percent": room.RakePercent,
		"winner_id":    room.WinnerId,
		"end_reason":   room.EndReason,
		"rake":         room.Rake,
		"created_at":   room.CreatedAt,
	}
	if room.IsReadyPending() {
		view["ready_seconds"] = pvpReadySeconds
	}
	if room.Status == model.GameRoomStatusFinished {
		view["rematch_seats"] = room.RematchSeats
		view["rematch_declined"] = room.RematchDeclined
		view["rematch_room_id"] = room.RematchRoomId
		setting := operation_setting.GetGameSetting()
		rule, ok := setting.PvpRuleOf(room.Game)
		game := pvpGames[room.Game]
		rematchEnabled := ok && game != nil && setting.GameEnabled(room.Game) && room.Seats == game.seats &&
			(room.Stake == 0 || validGameStake(room.Stake, rule.MaxStake))
		view["rematch_enabled"] = rematchEnabled
		if room.Stake > 0 && rematchEnabled {
			if room.RematchRoomId > 0 {
				if nextRoom, err := model.GetGameRoom(room.RematchRoomId); err == nil {
					view["rematch_terms"] = gameRoomTerms{
						Game: nextRoom.Game, Stake: nextRoom.Stake, Escrow: nextRoom.Escrow, Seats: nextRoom.Seats,
						RakePercent: nextRoom.RakePercent, MoveSeconds: nextRoom.MoveSeconds,
					}
					view["rematch_room_status"] = nextRoom.Status
				}
			} else if escrow, err := safeWagerMul(room.Stake, game.maxLoss); err == nil {
				view["rematch_terms"] = gameRoomTerms{
					Game: room.Game, Stake: room.Stake, Escrow: escrow, Seats: room.Seats,
					RakePercent: rule.RakePercent, MoveSeconds: rule.MoveSeconds,
				}
			}
		}
	}
	if seat == 0 && room.Status == model.GameRoomStatusWaiting && !room.IsReadyPending() {
		view["code"] = room.Code
	}
	if room.State != "" {
		game := pvpGames[room.Game]
		if game == nil {
			return nil, fmt.Errorf("unknown pvp game %s", room.Game)
		}
		state, err := game.engine.View([]byte(room.State), seat)
		if err != nil {
			return nil, err
		}
		view["state"] = state
	}
	return view, nil
}

func respondGameRoom(c *gin.Context, room *model.GameRoom, extra gin.H) {
	view, err := pvpRoomView(room, c.GetInt("id"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if room.Status == model.GameRoomStatusFinished || room.Status == model.GameRoomStatusCancelled || view["seat"] == -1 {
		pending, err := model.PendingGameRoomCredits(c.GetInt("id"), room.Id)
		if err != nil {
			respondGameRoomError(c, err)
			return
		}
		if len(pending) > 0 {
			view["pending_room_credits"] = pending
		}
	}
	for key, value := range extra {
		view[key] = value
	}
	common.ApiSuccess(c, view)
}

// pvpLobby 是大厅：某个游戏里等待对手的公开房间，以及玩家自己在这个游戏里等待中或对局中的房间。
func pvpLobby(ctx context.Context, userId int, game string) (gin.H, error) {
	rooms, err := model.ListWaitingPublicGameRooms([]string{game}, common.GetTimestamp()-pvpWaitingSeconds, pvpLobbyLimit)
	if err != nil {
		return nil, err
	}
	seats, names, err := pvpRoomParticipants(rooms)
	if err != nil {
		return nil, err
	}
	list := make([]gin.H, 0, len(rooms))
	for _, room := range rooms {
		list = append(list, gin.H{
			"id":           room.Id,
			"stake":        room.Stake,
			"escrow":       room.Escrow,
			"rake_percent": room.RakePercent,
			"move_seconds": room.MoveSeconds,
			"seats":        room.Seats,
			"player_count": room.Players,
			"locked":       room.Locked(),
			"members":      pvpRoomMembers(room, seats[room.Id], names),
			"host":         names[room.HostId],
			"own":          room.HostId == userId,
			"created_at":   room.CreatedAt,
		})
	}
	lobby := gin.H{"rooms": list, "active": nil}
	active, err := model.GetUserActiveGameRooms(userId)
	if err != nil {
		return nil, err
	}
	for _, room := range active {
		if room.Game != game {
			continue
		}
		if _, err := resolveGameRoom(ctx, room); err != nil {
			return nil, err
		}
		if room.Status == model.GameRoomStatusWaiting || room.Status == model.GameRoomStatusPlaying {
			view, err := pvpRoomView(room, userId)
			if err != nil {
				return nil, err
			}
			lobby["active"] = view
		}
		break
	}
	return lobby, nil
}

// pvpRecentRooms 是玩家在这个游戏里最近结束的对局：同桌玩家、押注与输赢。
func pvpRecentRooms(userId int, game string) ([]gin.H, error) {
	rooms, err := model.ListUserFinishedGameRooms(userId, game, pvpRecentLimit)
	if err != nil {
		return nil, err
	}
	seats, names, err := pvpRoomParticipants(rooms)
	if err != nil {
		return nil, err
	}
	recent := make([]gin.H, 0, len(rooms))
	for _, room := range rooms {
		net, mySeat, result := model.GameCoins(0), -1, "draw"
		for _, member := range seats[room.Id] {
			if member.UserId == userId {
				net = member.Net
				mySeat = member.Seat
				if member.Result != "" {
					result = member.Result
				}
			}
		}
		recent = append(recent, gin.H{
			"id":          room.Id,
			"seat":        mySeat,
			"stake":       room.Stake,
			"escrow":      room.Escrow,
			"net":         net,
			"members":     pvpRoomMembers(room, seats[room.Id], names),
			"rake":        room.Rake,
			"result":      result,
			"end_reason":  room.EndReason,
			"finished_at": room.FinishedAt,
		})
	}
	return recent, nil
}

func registerGameRoomRoutes(group *gin.RouterGroup) {
	group.GET("", middleware.GamePollRateLimit("rooms"), ListGameRooms)
	group.POST("", middleware.GamePlayRateLimit("room-create"), CreateGameRoom)
	group.POST("/match", middleware.GamePlayRateLimit("room-match"), MatchGameRoom)
	group.POST("/join", middleware.GamePlayRateLimit("room-join"), JoinGameRoomByCode)
	group.GET("/invite", middleware.GamePollRateLimit("room-invite"), PreviewGameRoomInvite)
	group.GET("/:id", middleware.GamePollRateLimit("room-poll"), PollGameRoom)
	group.POST("/:id/join", middleware.GamePlayRateLimit("room-join"), JoinGameRoomById)
	group.POST("/:id/move", middleware.GameActionRateLimit("room-move"), MoveGameRoom)
	group.POST("/:id/resign", middleware.GamePlayRateLimit("room-resign"), ResignGameRoom)
	group.POST("/:id/auto", middleware.GamePlayRateLimit("room-auto"), AutoGameRoom)
	group.POST("/:id/undo", middleware.GamePlayRateLimit("room-undo"), AskUndoGameRoom)
	group.POST("/:id/undo/answer", middleware.GamePlayRateLimit("room-undo"), AnswerUndoGameRoom)
	group.POST("/:id/draw", middleware.GamePlayRateLimit("room-draw"), OfferDrawGameRoom)
	group.POST("/:id/draw/answer", middleware.GamePlayRateLimit("room-draw"), AnswerDrawGameRoom)
	group.POST("/:id/cancel", middleware.GamePlayRateLimit("room-cancel"), CancelGameRoom)
	group.POST("/:id/leave", middleware.GamePlayRateLimit("room-leave"), LeaveGameRoom)
	group.POST("/:id/ready", middleware.GamePlayRateLimit("room-ready"), ReadyGameRoom)
	group.POST("/:id/rematch", middleware.GamePlayRateLimit("room-rematch"), RematchGameRoom)
	group.POST("/:id/rematch/join", middleware.GamePlayRateLimit("room-rematch"), JoinRematchGameRoom)
}

// pvpReadyWindowSeconds 返回满员后的准备确认时长(秒)；当前仅五子棋友谊赛启用 15 秒准备窗口。
func pvpReadyWindowSeconds(room *model.GameRoom) int {
	if room.Game == gameGomoku && room.Stake == 0 {
		return pvpReadySeconds
	}
	return 0
}

// 新客户端回传确认时看到的条件。只用于比较，扣币仍按实际房间计算。
type gameRoomTerms struct {
	Game        string          `json:"game"`
	Stake       model.GameCoins `json:"stake"`
	Escrow      model.GameCoins `json:"escrow"`
	Seats       int             `json:"seats"`
	RakePercent int             `json:"rake_percent"`
	MoveSeconds int             `json:"move_seconds"`
}

func (expected *gameRoomTerms) confirmed(c *gin.Context, room *model.GameRoom) bool {
	if expected == nil {
		return true // 兼容未携带确认条件的旧客户端。
	}
	actual := gameRoomTerms{
		Game: room.Game, Stake: room.Stake, Escrow: room.Escrow, Seats: room.Seats,
		RakePercent: room.RakePercent, MoveSeconds: room.MoveSeconds,
	}
	if *expected == actual {
		return true
	}
	c.JSON(http.StatusOK, gin.H{
		"success": false, "code": "room_terms_changed", "details": actual,
		"message": common.TranslateMessage(c, i18n.MsgGameRoomChanged),
	})
	return false
}

type gameRoomCreateRequest struct {
	RequestId string          `json:"request_id"`
	Game      string          `json:"game"`
	Stake     model.GameCoins `json:"stake"`
	Private   bool            `json:"private"`
	Seats     *int            `json:"seats"`
	Password  string          `json:"password"`
	Expected  *gameRoomTerms  `json:"expected"`
}

type gameRoomJoinRequest struct {
	RequestId string         `json:"request_id"`
	Code      string         `json:"code"`
	Password  string         `json:"password"`
	Expected  *gameRoomTerms `json:"expected"`
}

type gameRoomMoveRequest struct {
	Version int             `json:"version"`
	Move    json.RawMessage `json:"move"`
}

type gameRoomAutoRequest struct {
	Auto *bool `json:"auto"`
}

type gameRoomUndoAnswerRequest struct {
	Accept *bool `json:"accept"`
}

type gameRoomRematchRequest struct {
	Action string `json:"action"`
}

type gameRoomRematchJoinRequest struct {
	RequestId string         `json:"request_id"`
	Expected  *gameRoomTerms `json:"expected"`
}

// PreviewGameRoomInvite 只读取邀请码对应的入座条件，不扣币、不占座或暴露私密局面。
func PreviewGameRoomInvite(c *gin.Context) {
	code := strings.TrimSpace(c.Query("code"))
	if len(code) != pvpRoomCodeLength {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	room, err := model.GetWaitingGameRoomByCode(code)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if _, ok := pvpOpenRule(c, room.Game); !ok {
		return
	}
	if common.GetTimestamp()-room.CreatedAt > pvpWaitingSeconds {
		respondGameRoomError(c, model.ErrGameRoomNotFound)
		return
	}
	common.ApiSuccess(c, gin.H{
		"game": room.Game, "stake": room.Stake, "escrow": room.Escrow,
		"rake_percent": room.RakePercent, "move_seconds": room.MoveSeconds,
		"seats": room.Seats, "player_count": room.Players,
		"locked": room.Locked(), "status": room.Status,
	})
}

// ListGameRooms 返回某个对战游戏的大厅。
func ListGameRooms(c *gin.Context) {
	game := c.Query("game")
	if pvpGames[game] == nil {
		common.ApiErrorI18n(c, i18n.MsgGamePlayDisabled)
		return
	}
	lobby, err := pvpLobby(requestCtxOrBackground(c), c.GetInt("id"), game)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, lobby)
}

// pvpOpenRule 读出可以开房或加入的对战游戏的规则：游戏不存在或没开放时写好错误响应并返回 false。
func pvpOpenRule(c *gin.Context, game string) (operation_setting.PvpRule, bool) {
	setting := operation_setting.GetGameSetting()
	rule, ok := setting.PvpRuleOf(game)
	if !ok || pvpGames[game] == nil || !setting.GameEnabled(game) {
		common.ApiErrorI18n(c, i18n.MsgGamePlayDisabled)
		return rule, false
	}
	return rule, true
}

// validPvpStake 检查押注是 0(友谊赛)或 [0.01, MaxStake] 之内、最多两位小数，不是时写好错误响应并返回 false。
func validPvpStake(c *gin.Context, stake model.GameCoins, rule operation_setting.PvpRule) bool {
	if stake == 0 || validGameStake(stake, rule.MaxStake) {
		return true
	}
	common.ApiErrorI18n(c, i18n.MsgGameRoomStakeInvalid, map[string]any{"Max": rule.MaxStake})
	return false
}

// respondGameRoomError 把房间操作的常见错误换成给玩家看的提示；其他错误记日志后提示操作失败。
func respondGameRoomError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, model.ErrGameRoomNotFound):
		c.JSON(http.StatusOK, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgGameRoomNotFound), "code": "room_not_found"})
	case errors.Is(err, model.ErrGameRequestConflict):
		common.ApiErrorI18n(c, i18n.MsgGameRequestReused)
	case errors.Is(err, model.ErrGameRoomActive):
		common.ApiErrorI18n(c, i18n.MsgGameRoomActive)
	case errors.Is(err, model.ErrGameRoomChanged), errors.Is(err, model.ErrGameRoomFull):
		common.ApiErrorI18n(c, i18n.MsgGameRoomChanged)
	case errors.Is(err, model.ErrGameRoomSameIp):
		common.ApiErrorI18n(c, i18n.MsgGameRoomSameIp)
	case errors.Is(err, model.ErrGameCoinInsufficient):
		common.ApiErrorI18n(c, i18n.MsgGameCoinInsufficient)
	case errors.Is(err, model.ErrGameCoinAmountInvalid):
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
	case errors.Is(err, errPvpIllegalMove):
		common.ApiErrorI18n(c, i18n.MsgGameMoveInvalid)
	case errors.Is(err, errPvpUndoUnavailable):
		common.ApiErrorI18n(c, i18n.MsgGameUndoUnavailable)
	case errors.Is(err, errPvpUndoPending):
		common.ApiErrorI18n(c, i18n.MsgGameUndoPending)
	case errors.Is(err, errPvpUndoDeclined):
		common.ApiErrorI18n(c, i18n.MsgGameUndoDeclined)
	case errors.Is(err, errPvpUndoNoRequest):
		common.ApiErrorI18n(c, i18n.MsgGameUndoNoRequest)
	case errors.Is(err, errPvpDrawPending):
		common.ApiErrorI18n(c, i18n.MsgGameDrawPending)
	case errors.Is(err, errPvpDrawNoRequest):
		common.ApiErrorI18n(c, i18n.MsgGameDrawNoRequest)
	case errors.Is(err, errPvpDrawUnavailable):
		common.ApiErrorI18n(c, i18n.MsgGameDrawUnavailable)
	default:
		common.SysError(fmt.Sprintf("game room operation failed for user %d: %v", c.GetInt("id"), err))
		common.ApiErrorI18n(c, i18n.MsgGamePlayFailed)
	}
}

// preparePvpEntry 在检查当前配置和查找等待房之前重放收据。匹配选房和兜底开房共用同一编号。
func preparePvpEntry(c *gin.Context, operation string, roomId int, requestId *string, req any) (model.GameRoomEntryReceipt, bool) {
	var entry model.GameRoomEntryReceipt
	if *requestId == "" {
		return entry, true // 兼容尚未发送编号的旧客户端。
	}
	id, ok := normalizeGameRequestId(*requestId)
	if !ok || id == "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return entry, false
	}
	*requestId = id
	hash, err := gameRequestHash([]any{roomId, req})
	if err != nil {
		respondGameRoomError(c, err)
		return entry, false
	}
	entry = model.GameRoomEntryReceipt{UserId: c.GetInt("id"), Operation: operation, RequestId: id, RequestHash: hash}
	room, balance, err := entry.Replay()
	if err != nil {
		respondGameRoomError(c, err)
		return entry, false
	}
	if room == nil {
		return entry, true
	}
	changed, err := resolveGameRoom(requestCtxOrBackground(c), room)
	if err != nil {
		respondGameRoomError(c, err)
		return entry, false
	}
	if changed {
		account, err := model.GetGameCoinAccount(entry.UserId)
		if err != nil {
			respondGameRoomError(c, err)
			return entry, false
		}
		balance = account.Balance
	}
	extra := gin.H{"balance": balance}
	if operation == "rematch" {
		extra["rematch_from"] = roomId
	}
	respondGameRoom(c, room, extra)
	return entry, false
}

// createPvpRoom 按规则开一个等待对手的房间并押下押注，返回 nil 时已写好错误响应。
func createPvpRoom(c *gin.Context, req gameRoomCreateRequest, rule operation_setting.PvpRule, entry model.GameRoomEntryReceipt) (*model.GameRoom, model.GameCoins) {
	escrow, err := safeWagerMul(req.Stake, pvpGames[req.Game].maxLoss)
	if err != nil {
		respondGameRoomError(c, err)
		return nil, 0
	}
	room := &model.GameRoom{
		Game:        req.Game,
		Stake:       req.Stake,
		Escrow:      escrow,
		Seats:       pvpGames[req.Game].seats,
		Private:     req.Private,
		Code:        common.GetRandomString(pvpRoomCodeLength),
		HostId:      c.GetInt("id"),
		RakePercent: rule.RakePercent,
		MoveSeconds: rule.MoveSeconds,
	}
	if !req.Expected.confirmed(c, room) {
		return nil, 0
	}
	if req.Password != "" {
		hash, err := common.Password2Hash(req.Password)
		if err != nil {
			respondGameRoomError(c, err)
			return nil, 0
		}
		room.PasswordHash = hash
	}
	balance, err := entry.CreateGameRoom(room, gameRewardIpKey(c.ClientIP()))
	if err != nil {
		respondGameRoomError(c, err)
		return nil, 0
	}
	return room, balance
}

// CreateGameRoom 开一个等待对手的房间。私密房间不在大厅列出，把带邀请码的链接发给朋友就能加入。
func CreateGameRoom(c *gin.Context) {
	var req gameRoomCreateRequest
	if err := decodeGameRequest(c, &req); err != nil || len(req.Password) > pvpRoomPasswordMaxBytes {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	entry, ok := preparePvpEntry(c, "create", 0, &req.RequestId, &req)
	if !ok {
		return
	}
	rule, ok := pvpOpenRule(c, req.Game)
	if !ok || !validPvpStake(c, req.Stake, rule) {
		return
	}
	if req.Seats != nil && *req.Seats != pvpGames[req.Game].seats {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	room, balance := createPvpRoom(c, req, rule, entry)
	if room == nil {
		return
	}
	respondGameRoom(c, room, gin.H{"balance": balance})
}

// joinPvpRoom 以玩家身份加入等待中的房间，坐满后开局，首个行动座位随机决定。押注对局不能和同一 IP 下的账号对战。
// 返回 false 时已写好错误响应。
func joinPvpRoom(c *gin.Context, room *model.GameRoom, req gameRoomJoinRequest, entry model.GameRoomEntryReceipt) bool {
	userId := c.GetInt("id")
	if _, ok := pvpOpenRule(c, room.Game); !ok {
		return false
	}
	if room.Seats != pvpGames[room.Game].seats {
		common.ApiErrorI18n(c, i18n.MsgGamePlayDisabled)
		return false
	}
	if _, err := resolveGameRoom(requestCtxOrBackground(c), room); err != nil {
		respondGameRoomError(c, err)
		return false
	}
	ip := gameRewardIpKey(c.ClientIP())
	switch {
	case room.HostId == userId:
		common.ApiErrorI18n(c, i18n.MsgGameRoomSelf)
		return false
	case room.Status != model.GameRoomStatusWaiting:
		common.ApiErrorI18n(c, i18n.MsgGameRoomStarted)
		return false
	case room.Locked() && !common.ValidatePasswordAndHash(req.Password, room.PasswordHash):
		common.ApiErrorI18n(c, i18n.MsgGameRoomPassword)
		return false
	}
	if !req.Expected.confirmed(c, room) {
		return false
	}
	balance, err := entry.JoinGameRoomReady(room, userId, ip, pvpReadyWindowSeconds(room), func(seats []model.GameRoomSeat) (model.GameRoomStart, error) {
		return startPvpRoom(room, seats)
	})
	if err != nil {
		respondGameRoomError(c, err)
		return false
	}
	gameRoomWatch.notify(room.Id)
	respondGameRoom(c, room, gin.H{"balance": balance})
	return true
}

// startPvpRoom 在所有规则要求的座位坐满后，于最后一位玩家入座的事务中创建局面。
func startPvpRoom(room *model.GameRoom, seats []model.GameRoomSeat) (model.GameRoomStart, error) {
	game := pvpGames[room.Game]
	if game == nil || room.Seats != game.seats || len(seats) != game.seats {
		return model.GameRoomStart{}, errors.New("invalid game room seats")
	}
	first, err := randomSeat(room.Seats)
	if err != nil {
		return model.GameRoomStart{}, err
	}
	state, err := game.engine.New(first)
	if err != nil {
		return model.GameRoomStart{}, err
	}
	return model.GameRoomStart{
		State: string(state.Data), ToMove: state.ToMove,
		Deadline: common.GetTimestamp() + int64(room.MoveSeconds),
	}, nil
}

// JoinGameRoomById 加入大厅里的一个公开房间。私密房间只能凭邀请码加入，按编号找不到。
func JoinGameRoomById(c *gin.Context) {
	var req gameRoomJoinRequest
	if err := decodeGameRequest(c, &req); (err != nil && !errors.Is(err, io.EOF)) || len(req.Password) > pvpRoomPasswordMaxBytes {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	id, _ := strconv.Atoi(c.Param("id"))
	req.Code = ""
	entry, ok := preparePvpEntry(c, "join_id", id, &req.RequestId, &req)
	if !ok {
		return
	}
	room, err := model.GetGameRoom(id)
	if err == nil && room.Private {
		err = model.ErrGameRoomNotFound
	}
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	joinPvpRoom(c, room, req, entry)
}

// JoinGameRoomByCode 凭邀请码加入房间，私密房间只能这样加入。
func JoinGameRoomByCode(c *gin.Context) {
	var req gameRoomJoinRequest
	if err := decodeGameRequest(c, &req); err != nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	req.Code = strings.TrimSpace(req.Code)
	if req.Code == "" || len(req.Password) > pvpRoomPasswordMaxBytes {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	entry, ok := preparePvpEntry(c, "join_code", 0, &req.RequestId, &req)
	if !ok {
		return
	}
	room, err := model.GetWaitingGameRoomByCode(req.Code)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	joinPvpRoom(c, room, req, entry)
}

// MatchGameRoom 快速匹配：加入大厅里押注相同、等得最久的房间，没有时开一个公开房间等别人来。
func MatchGameRoom(c *gin.Context) {
	var req gameRoomCreateRequest
	if err := decodeGameRequest(c, &req); err != nil || req.Password != "" {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	req.Private = false
	entry, ok := preparePvpEntry(c, "match", 0, &req.RequestId, &req)
	if !ok {
		return
	}
	rule, ok := pvpOpenRule(c, req.Game)
	if !ok || !validPvpStake(c, req.Stake, rule) {
		return
	}
	if req.Seats != nil && *req.Seats != pvpGames[req.Game].seats {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	userId := c.GetInt("id")
	excludeIp := ""
	if req.Stake > 0 {
		excludeIp = gameRewardIpKey(c.ClientIP())
	}
	// 同时匹配的几个人可能挑中同一个房间，被人抢先时换下一个。
	for attempt := 0; attempt < 3; attempt++ {
		room, err := model.FindGameRoomMatch(req.Game, req.Stake, pvpGames[req.Game].seats, userId, excludeIp)
		if err != nil {
			respondGameRoomError(c, err)
			return
		}
		if room == nil {
			break
		}
		if _, err := resolveGameRoom(requestCtxOrBackground(c), room); err != nil {
			respondGameRoomError(c, err)
			return
		}
		if room.Status != model.GameRoomStatusWaiting {
			continue
		}
		// 最早的同底注房间可能仍使用旧抽成和限时。
		if !req.Expected.confirmed(c, room) {
			return
		}
		balance, err := entry.JoinGameRoomReady(room, userId, gameRewardIpKey(c.ClientIP()), pvpReadyWindowSeconds(room), func(seats []model.GameRoomSeat) (model.GameRoomStart, error) {
			return startPvpRoom(room, seats)
		})
		if errors.Is(err, model.ErrGameRoomChanged) || errors.Is(err, model.ErrGameRoomFull) {
			continue
		}
		if err != nil {
			respondGameRoomError(c, err)
			return
		}
		gameRoomWatch.notify(room.Id)
		respondGameRoom(c, room, gin.H{"balance": balance})
		return
	}
	room, balance := createPvpRoom(c, req, rule, entry)
	if room == nil {
		return
	}
	respondGameRoom(c, room, gin.H{"balance": balance})
}

// loadPlayerGameRoom 读出房间并处理到期的情况；viewer 不是房间里的玩家时回应错误。返回 nil 时已写好错误响应。
func loadPlayerGameRoom(c *gin.Context) *model.GameRoom {
	id, _ := strconv.Atoi(c.Param("id"))
	room, err := model.GetGameRoom(id)
	if err != nil {
		respondGameRoomError(c, err)
		return nil
	}
	seats, err := model.GetGameRoomSeats([]int{room.Id})
	if err != nil {
		respondGameRoomError(c, err)
		return nil
	}
	seat := -1
	for _, member := range seats[room.Id] {
		if member.UserId == c.GetInt("id") {
			seat = member.Seat
			break
		}
	}
	if seat < 0 {
		c.JSON(http.StatusOK, gin.H{"success": false, "message": common.TranslateMessage(c, i18n.MsgGameRoomNotPlayer), "code": "room_not_player"})
		return nil
	}
	c.Set("game_room_seat", seat)
	if _, err := resolveGameRoom(requestCtxOrBackground(c), room); err != nil {
		respondGameRoomError(c, err)
		return nil
	}
	return room
}

// PollGameRoom 长轮询房间：房间版本比 after 新时立即返回，否则等到有变化、这一步超时或最多 pvpPollTimeout。
// 不带 after 时立即返回当前状态。
func PollGameRoom(c *gin.Context) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	after, err := strconv.Atoi(c.DefaultQuery("after", "-1"))
	if err != nil {
		after = -1
	}
	giveUp := time.Now().Add(pvpPollTimeout)
	for room.Version <= after && time.Now().Before(giveUp) {
		wait := time.Until(giveUp)
		if (room.Status == model.GameRoomStatusPlaying || room.IsReadyPending()) && room.Deadline > 0 {
			// 这一步或满员准备快到截止时间时提前醒来，超时裁决要及时告诉双方。
			wait = min(wait, max(time.Until(time.Unix(room.Deadline+1, 0)), 10*time.Millisecond))
		}
		changed, cancel := gameRoomWatch.watch(room.Id, room.Version)
		select {
		case <-changed:
		case <-time.After(wait):
		case <-c.Request.Context().Done():
			cancel()
			return
		}
		cancel()
		// 等待期间玩家可能已从另一页面离座，重新检查成员身份。
		room = loadPlayerGameRoom(c)
		if room == nil {
			return
		}
	}
	respondGameRoom(c, room, nil)
}

// MoveGameRoom 走一步。请求带着玩家看到的房间版本，期间对手已经走了或对局已结束时拒绝，玩家刷新后再走。
func MoveGameRoom(c *gin.Context) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	var req gameRoomMoveRequest
	if err := decodeGameRequest(c, &req); err != nil || len(req.Move) == 0 {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	seat := c.GetInt("game_room_seat")
	game := pvpGames[room.Game]
	if game == nil || room.Seats != game.seats {
		common.ApiErrorI18n(c, i18n.MsgGamePlayDisabled)
		return
	}
	_, simultaneous := game.engine.(pvpSimultaneous)
	for attempt := 1; ; attempt++ {
		switch {
		case room.Status != model.GameRoomStatusPlaying || (req.Version != room.Version && !simultaneous):
			common.ApiErrorI18n(c, i18n.MsgGameRoomChanged)
			return
		case room.ToMove >= 0 && room.ToMove != seat:
			common.ApiErrorI18n(c, i18n.MsgGameRoomNotYourTurn)
			return
		}
		next, err := game.engine.Play([]byte(room.State), seat, req.Move)
		if err != nil {
			respondGameRoomError(c, err)
			return
		}
		if next.Over {
			err = settlePvpRoom(room, game, next)
		} else {
			// 自己走了一步就不再托管。
			auto := room.AutoSeats &^ (1 << seat)
			err = model.UpdateGameRoomState(room, string(next.Data), next.ToMove, common.GetTimestamp()+pvpMoveSeconds(room, next.ToMove, auto), auto)
		}
		if errors.Is(err, model.ErrGameRoomChanged) && simultaneous && attempt < pvpMoveAttempts {
			if room, err = model.GetGameRoom(room.Id); err != nil {
				respondGameRoomError(c, err)
				return
			}
			continue
		}
		if err != nil {
			respondGameRoomError(c, err)
			return
		}
		gameRoomWatch.notify(room.Id)
		respondGameRoom(c, room, nil)
		return
	}
}

// ResignGameRoom 认输，对手获胜。多人游戏不能认输(会连累队友)，要离开可以托管。
func ResignGameRoom(c *gin.Context) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	if room.Status != model.GameRoomStatusPlaying {
		respondGameRoom(c, room, nil)
		return
	}
	game := pvpGames[room.Game]
	if game == nil || room.Seats != game.seats {
		common.ApiErrorI18n(c, i18n.MsgGamePlayDisabled)
		return
	}
	if game.table != nil {
		common.ApiErrorI18n(c, i18n.MsgGameRoomResignTeam)
		return
	}
	seat := c.GetInt("game_room_seat")
	if err := finishPvpRoom(room, game, duelScores(1-seat), model.GameRoomEndResign, room.State); err != nil {
		respondGameRoomError(c, err)
		return
	}
	gameRoomWatch.notify(room.Id)
	respondGameRoom(c, room, nil)
}

// AutoGameRoom 打开或取消自己座位的托管，只有多人对战可以托管。托管不改变这一步从哪里开始计时：轮到自己时打开托管，AI 在
// 这一步开始 pvpAutoMoveSeconds 秒后替自己走，已经过了就马上走；取消托管拿回这一步剩下的时间，来回切换也拖不了时间。
func AutoGameRoom(c *gin.Context) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	var req gameRoomAutoRequest
	if err := decodeGameRequest(c, &req); err != nil || req.Auto == nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	if game := pvpGames[room.Game]; game == nil || game.table == nil {
		common.ApiErrorI18n(c, i18n.MsgGameRoomAutoUnsupported)
		return
	}
	if room.Status != model.GameRoomStatusPlaying {
		respondGameRoom(c, room, nil)
		return
	}
	seat := c.GetInt("game_room_seat")
	auto := room.AutoSeats &^ (1 << seat)
	if *req.Auto {
		auto |= 1 << seat
	}
	if auto != room.AutoSeats {
		start := room.Deadline - pvpMoveSeconds(room, room.ToMove, room.AutoSeats)
		if err := model.UpdateGameRoomState(room, room.State, room.ToMove, start+pvpMoveSeconds(room, room.ToMove, auto), auto); err != nil {
			respondGameRoomError(c, err)
			return
		}
		gameRoomWatch.notify(room.Id)
		if _, err := resolveGameRoom(requestCtxOrBackground(c), room); err != nil {
			respondGameRoomError(c, err)
			return
		}
	}
	respondGameRoom(c, room, nil)
}

// loadUndoGameRoom 读出可以悔棋的对局中的房间：游戏不支持悔棋时回应错误，房间不在对局中时回应房间现在的样子。返回 nil
// 时已写好响应。
func loadUndoGameRoom(c *gin.Context) (*model.GameRoom, pvpUndoable) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return nil, nil
	}
	game := pvpGames[room.Game]
	undo, ok := pvpUndoable(nil), false
	if game != nil && room.Seats == game.seats {
		undo, ok = game.engine.(pvpUndoable)
	}
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgGameUndoUnsupported)
		return nil, nil
	}
	if room.Status != model.GameRoomStatusPlaying {
		respondGameRoom(c, room, nil)
		return nil, nil
	}
	return room, undo
}

// loadDrawGameRoom 读出可以求和的对局中的房间：游戏不支持求和时回应错误，房间不在对局中时回应房间现在的样子。返回 nil
// 时已写好响应。
func loadDrawGameRoom(c *gin.Context) (*model.GameRoom, pvpDrawable) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return nil, nil
	}
	game := pvpGames[room.Game]
	draw, ok := pvpDrawable(nil), false
	if game != nil && room.Seats == game.seats {
		draw, ok = game.engine.(pvpDrawable)
	}
	if !ok {
		common.ApiErrorI18n(c, i18n.MsgGameDrawUnsupported)
		return nil, nil
	}
	if room.Status != model.GameRoomStatusPlaying {
		respondGameRoom(c, room, nil)
		return nil, nil
	}
	return room, draw
}

// AskUndoGameRoom 提出悔棋，等对手同意。要付费时先看余额够不够，免得对手同意了才发现付不起；计时照常，不因为请求暂停。
func AskUndoGameRoom(c *gin.Context) {
	room, undo := loadUndoGameRoom(c)
	if room == nil {
		return
	}
	next, cost, err := undo.UndoAsk([]byte(room.State), c.GetInt("game_room_seat"))
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if cost > 0 {
		account, err := model.GetGameCoinAccount(c.GetInt("id"))
		if err != nil {
			respondGameRoomError(c, err)
			return
		}
		if account.Balance < cost {
			respondGameRoomError(c, model.ErrGameCoinInsufficient)
			return
		}
	}
	if err := model.UpdateGameRoomState(room, string(next.Data), room.ToMove, room.Deadline, room.AutoSeats); err != nil {
		respondGameRoomError(c, err)
		return
	}
	gameRoomWatch.notify(room.Id)
	respondGameRoom(c, room, nil)
}

// AnswerUndoGameRoom 回应对手的悔棋请求。同意时撤回棋步、轮到对手重新走并给他完整的每步限时，同一个事务里扣下他这次悔棋的
// 费用；他的余额这时已经不够时悔棋不执行，请求留着，可以拒绝或接着走棋。
func AnswerUndoGameRoom(c *gin.Context) {
	room, undo := loadUndoGameRoom(c)
	if room == nil {
		return
	}
	var req gameRoomUndoAnswerRequest
	if err := decodeGameRequest(c, &req); err != nil || req.Accept == nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	answer, err := undo.UndoAnswer([]byte(room.State), c.GetInt("game_room_seat"), *req.Accept)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	next := answer.State
	if answer.Payer < 0 {
		err = model.UpdateGameRoomState(room, string(next.Data), room.ToMove, room.Deadline, room.AutoSeats)
	} else {
		var seats map[int][]model.GameRoomSeat
		if seats, err = model.GetGameRoomSeats([]int{room.Id}); err == nil {
			payer := 0
			for _, member := range seats[room.Id] {
				if member.Seat == answer.Payer {
					payer = member.UserId
				}
			}
			deadline := common.GetTimestamp() + pvpMoveSeconds(room, next.ToMove, room.AutoSeats)
			_, err = model.UndoGameRoomState(room, string(next.Data), next.ToMove, deadline, room.AutoSeats, payer, answer.Cost)
		}
	}
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	gameRoomWatch.notify(room.Id)
	respondGameRoom(c, room, nil)
}

// OfferDrawGameRoom 提议和棋，等对手回应。求和本身不收费也不改动棋局，每步限时照常走。
func OfferDrawGameRoom(c *gin.Context) {
	room, draw := loadDrawGameRoom(c)
	if room == nil {
		return
	}
	next, err := draw.DrawOffer([]byte(room.State), c.GetInt("game_room_seat"))
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if err := model.UpdateGameRoomState(room, string(next.Data), room.ToMove, room.Deadline, room.AutoSeats); err != nil {
		respondGameRoomError(c, err)
		return
	}
	gameRoomWatch.notify(room.Id)
	respondGameRoom(c, room, nil)
}

// AnswerDrawGameRoom 回应对手的求和请求。同意时这局按和棋结束并结算(押注退回)，拒绝时只清掉请求，双方接着下、之后都能
// 再提。
func AnswerDrawGameRoom(c *gin.Context) {
	room, draw := loadDrawGameRoom(c)
	if room == nil {
		return
	}
	var req gameRoomUndoAnswerRequest
	if err := decodeGameRequest(c, &req); err != nil || req.Accept == nil {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	next, err := draw.DrawAnswer([]byte(room.State), c.GetInt("game_room_seat"), *req.Accept)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if next.Over {
		err = settlePvpRoom(room, pvpGames[room.Game], next)
	} else {
		err = model.UpdateGameRoomState(room, string(next.Data), room.ToMove, room.Deadline, room.AutoSeats)
	}
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	gameRoomWatch.notify(room.Id)
	respondGameRoom(c, room, nil)
}

// LeaveGameRoom 离开还没开局的房间并退回押注，房主离开时关闭房间。
func LeaveGameRoom(c *gin.Context) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	if err := model.LeaveGameRoom(room, c.GetInt("id")); err != nil {
		respondGameRoomError(c, err)
		return
	}
	gameRoomWatch.notify(room.Id)
	account, err := model.GetGameCoinAccount(c.GetInt("id"))
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	respondGameRoom(c, room, gin.H{"balance": account.Balance})
}

// CancelGameRoom 房主关闭还没等到对手的房间，押注退回。
func CancelGameRoom(c *gin.Context) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	if room.HostId != c.GetInt("id") {
		common.ApiErrorI18n(c, i18n.MsgGameRoomNotHost)
		return
	}
	if room.Status == model.GameRoomStatusWaiting {
		reason := model.GameRoomEndCancel
		if room.IsReadyPending() {
			reason = model.GameRoomEndReadyLeft
		}
		if err := model.CancelGameRoom(room, reason); err != nil {
			respondGameRoomError(c, err)
			return
		}
		gameRoomWatch.notify(room.Id)
	}
	account, err := model.GetGameCoinAccount(c.GetInt("id"))
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	respondGameRoom(c, room, gin.H{"balance": account.Balance})
}

// ReadyGameRoom 在满员准备确认窗口里提交准备；重复提交幂等。全员确认后在同一事务里开局。
func ReadyGameRoom(c *gin.Context) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	if room.Status == model.GameRoomStatusPlaying || room.Status == model.GameRoomStatusCancelled {
		respondGameRoom(c, room, nil)
		return
	}
	before := room.Version
	if err := model.ReadyGameRoom(room, c.GetInt("id"), func(seats []model.GameRoomSeat) (model.GameRoomStart, error) {
		return startPvpRoom(room, seats)
	}); err != nil {
		respondGameRoomError(c, err)
		return
	}
	if room.Version != before {
		gameRoomWatch.notify(room.Id)
	}
	respondGameRoom(c, room, nil)
}

var errPvpTermsMismatch = errors.New("room terms changed")

// RematchGameRoom 在已结束的房间上邀请/同意或拒绝同桌再玩一局。零押注全员同意后自动创建并开局；押注局全员同意后由玩家逐人确认预扣再入座。
func RematchGameRoom(c *gin.Context) {
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	var req gameRoomRematchRequest
	if err := decodeGameRequest(c, &req); err != nil && !errors.Is(err, io.EOF) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	accept := true
	switch strings.TrimSpace(req.Action) {
	case "", "accept":
		accept = true
	case "decline":
		accept = false
	default:
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	var nextTemplate *model.GameRoom
	if accept {
		rule, ok := pvpOpenRule(c, room.Game)
		if !ok || !validPvpStake(c, room.Stake, rule) {
			return
		}
		if room.Seats != pvpGames[room.Game].seats {
			common.ApiErrorI18n(c, i18n.MsgGamePlayDisabled)
			return
		}
		if room.Stake == 0 {
			nextTemplate = &model.GameRoom{
				Game:        room.Game,
				Seats:       room.Seats,
				Code:        common.GetRandomString(pvpRoomCodeLength),
				RakePercent: rule.RakePercent,
				MoveSeconds: rule.MoveSeconds,
			}
		}
	}
	before := room.Version
	created, err := model.VoteRematchGameRoom(room, c.GetInt("id"), accept, nextTemplate, func(seats []model.GameRoomSeat) (model.GameRoomStart, error) {
		return startPvpRoom(nextTemplate, seats)
	})
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if room.Version != before {
		gameRoomWatch.notify(room.Id)
	}
	if created != nil {
		respondGameRoom(c, created, gin.H{"rematch_from": room.Id})
		return
	}
	respondGameRoom(c, room, nil)
}

// JoinRematchGameRoom 让押注同桌续局中的玩家在逐人确认预扣后入座新房间。
func JoinRematchGameRoom(c *gin.Context) {
	var req gameRoomRematchJoinRequest
	if err := decodeGameRequest(c, &req); err != nil && !errors.Is(err, io.EOF) {
		common.ApiErrorI18n(c, i18n.MsgInvalidParams)
		return
	}
	id, _ := strconv.Atoi(c.Param("id"))
	entry, ok := preparePvpEntry(c, "rematch", id, &req.RequestId, &req)
	if !ok {
		return
	}
	room := loadPlayerGameRoom(c)
	if room == nil {
		return
	}
	rule, ok := pvpOpenRule(c, room.Game)
	if !ok || !validPvpStake(c, room.Stake, rule) {
		return
	}
	game := pvpGames[room.Game]
	if game == nil || room.Seats != game.seats {
		common.ApiErrorI18n(c, i18n.MsgGamePlayDisabled)
		return
	}
	escrow, err := safeWagerMul(room.Stake, game.maxLoss)
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	nextTemplate := &model.GameRoom{
		Game:        room.Game,
		Stake:       room.Stake,
		Escrow:      escrow,
		Seats:       room.Seats,
		Code:        common.GetRandomString(pvpRoomCodeLength),
		RakePercent: rule.RakePercent,
		MoveSeconds: rule.MoveSeconds,
	}
	var mismatched *gameRoomTerms
	beforeFinished := room.Version
	nextRoom, balance, err := entry.JoinRematchGameRoom(
		room,
		c.GetInt("id"),
		gameRewardIpKey(c.ClientIP()),
		nextTemplate,
		func(target *model.GameRoom) error {
			if req.Expected == nil {
				return nil
			}
			actual := gameRoomTerms{
				Game: target.Game, Stake: target.Stake, Escrow: target.Escrow, Seats: target.Seats,
				RakePercent: target.RakePercent, MoveSeconds: target.MoveSeconds,
			}
			if *req.Expected == actual {
				return nil
			}
			mismatched = &actual
			return errPvpTermsMismatch
		},
		func(target *model.GameRoom, seats []model.GameRoomSeat) (model.GameRoomStart, error) {
			return startPvpRoom(target, seats)
		},
	)
	if errors.Is(err, errPvpTermsMismatch) && mismatched != nil {
		c.JSON(http.StatusOK, gin.H{
			"success": false, "code": "room_terms_changed", "details": *mismatched,
			"message": common.TranslateMessage(c, i18n.MsgGameRoomChanged),
		})
		return
	}
	if err != nil {
		respondGameRoomError(c, err)
		return
	}
	if room.Version != beforeFinished {
		gameRoomWatch.notify(room.Id)
	}
	gameRoomWatch.notify(nextRoom.Id)
	respondGameRoom(c, nextRoom, gin.H{"balance": balance, "rematch_from": room.Id})
}
