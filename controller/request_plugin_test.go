package controller

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relay/requestplugin"
	"github.com/QuantumNous/new-api/service/authz"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"

	"github.com/gin-contrib/sessions"
	"github.com/gin-contrib/sessions/cookie"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

const historyGuardKey = "liyw0205_history_guard"

func loadHistoryGuardFixture(t *testing.T) string {
	t.Helper()
	source, err := os.ReadFile(filepath.Join("..", "pkg", "jsplugin", "testdata", "history_guard_v0_2_0.js"))
	require.NoError(t, err)
	return string(source)
}

func setupRequestPluginControllerTest(t *testing.T) (*gorm.DB, *gin.Engine, model.User, model.User) {
	t.Helper()
	require.NoError(t, i18n.Init())

	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "request_plugin.db")), &gorm.Config{})
	require.NoError(t, err)
	if sqlDB, dbErr := db.DB(); dbErr == nil {
		sqlDB.SetMaxOpenConns(1)
	}
	require.NoError(t, db.AutoMigrate(
		&model.User{},
		&model.Channel{},
		&model.Ability{},
		&model.Task{},
		&model.TaskPlugin{},
		&model.Option{},
		&model.Log{},
		&model.CasbinRule{},
		&model.AuthzRole{},
	))

	prevDB, prevLogDB, prevReadDB := model.DB, model.LOG_DB, model.RO_DB
	prevRedis, prevMemory := common.RedisEnabled, common.MemoryCacheEnabled
	prevMaster := common.IsMasterNode
	prevMainType, prevLogType := common.MainDatabaseType(), common.LogDatabaseType()
	prevOptionMap := common.OptionMap
	prevInstances := request_plugin_setting.GetInstances()
	prevMasterEnabled := jsplugin.DefaultRegistry.Enabled()

	model.DB, model.LOG_DB, model.RO_DB = db, db, nil
	common.RedisEnabled, common.MemoryCacheEnabled, common.IsMasterNode = false, false, true
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	common.OptionMapRWMutex.Lock()
	common.OptionMap = map[string]string{}
	common.OptionMapRWMutex.Unlock()
	request_plugin_setting.SetInstances(nil)
	requestplugin.SetUnloadedPlugins(nil)

	t.Cleanup(func() {
		jsplugin.DefaultRegistry.SetEnabled(prevMasterEnabled)
		request_plugin_setting.SetInstances(prevInstances)
		requestplugin.SetUnloadedPlugins(nil)
		common.OptionMapRWMutex.Lock()
		common.OptionMap = prevOptionMap
		common.OptionMapRWMutex.Unlock()
		model.DB, model.LOG_DB, model.RO_DB = prevDB, prevLogDB, prevReadDB
		common.RedisEnabled, common.MemoryCacheEnabled, common.IsMasterNode = prevRedis, prevMemory, prevMaster
		common.SetDatabaseTypes(prevMainType, prevLogType)
		sqlDB, closeErr := db.DB()
		if closeErr == nil {
			_ = sqlDB.Close()
		}
	})

	require.NoError(t, authz.Init(db))
	rootToken := "rp-test-root-token"
	adminToken := "rp-test-admin-token"
	root := model.User{Username: "rp-root", Role: common.RoleRootUser, Status: common.UserStatusEnabled, AffCode: "rproot", AccessToken: &rootToken}
	admin := model.User{Username: "rp-admin", Role: common.RoleAdminUser, Status: common.UserStatusEnabled, AffCode: "rpadmn", AccessToken: &adminToken}
	require.NoError(t, db.Create(&root).Error)
	require.NoError(t, db.Create(&admin).Error)

	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(sessions.Sessions("session", cookie.NewStore([]byte("rp-test-cookie-secret"))))
	api := engine.Group("/api")
	{
		taskPluginRoute := api.Group("/plugin/task")
		taskPluginRoute.Use(middleware.RootAuth())
		{
			taskPluginRoute.GET("", ListTaskPlugins)
			taskPluginRoute.POST("", UploadTaskPlugin)
			taskPluginRoute.POST("/:key/activate", ActivateTaskPlugin)
			taskPluginRoute.POST("/:key/status", SetTaskPluginStatus)
		}
		api.GET("/task_plugin_options", middleware.AdminAuth(), middleware.RequirePermission(authz.TaskPluginBind), GetTaskPluginOptions)
		rpRoute := api.Group("/request_plugin")
		{
			rpRoute.GET("/instances", middleware.AdminAuth(), middleware.RequirePermission(authz.TaskPluginBind), GetRequestPluginInstances)
			rpRoute.PUT("/instances", middleware.RootAuth(), UpdateRequestPluginInstances)
			rpRoute.POST("/dry_run", middleware.RootAuth(), DryRunRequestPlugin)
		}
		api.PUT("/option/", middleware.RootAuth(), UpdateOption)
		api.POST("/channel/", middleware.AdminAuth(), middleware.RequirePermission(authz.ChannelSensitiveWrite), AddChannel)
		api.PUT("/channel/", middleware.AdminAuth(), middleware.RequirePermission(authz.ChannelWrite), UpdateChannel)
	}
	return db, engine, root, admin
}

func performAPIRequest(t *testing.T, engine *gin.Engine, user model.User, method, path string, payload any) (*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	var bodyReader *bytes.Reader
	if payload == nil {
		bodyReader = bytes.NewReader(nil)
	} else if str, ok := payload.(string); ok {
		bodyReader = bytes.NewReader([]byte(str))
	} else {
		raw, err := common.Marshal(payload)
		require.NoError(t, err)
		bodyReader = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, path, bodyReader)
	req.Header.Set("Authorization", "Bearer "+user.GetAccessToken())
	req.Header.Set("New-Api-User", strconv.Itoa(user.Id))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	var decoded map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &decoded), rec.Body.String())
	return rec, decoded
}

func buildResponsesTurnsPayload(t *testing.T, turns int) json.RawMessage {
	t.Helper()
	items := make([]map[string]any, 0, turns*3)
	for i := 0; i < turns; i++ {
		callID := fmt.Sprintf("call_%03d", i)
		items = append(items,
			map[string]any{"type": "message", "role": "user", "content": fmt.Sprintf("turn %d", i)},
			map[string]any{"type": "function_call", "call_id": callID, "name": "read_file", "arguments": "{}"},
			map[string]any{"type": "function_call_output", "call_id": callID, "output": "ok"},
		)
	}
	raw, err := common.Marshal(map[string]any{
		"model": "gpt-5",
		"input": items,
	})
	require.NoError(t, err)
	return raw
}

func countResponsesModelTurns(items []any) int {
	lastSide := ""
	turns := 0
	for _, raw := range items {
		item, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		typ, _ := item["type"].(string)
		role, _ := item["role"].(string)
		side := ""
		switch {
		case typ == "function_call" || typ == "custom_tool_call" || typ == "reasoning":
			side = "model"
		case typ == "function_call_output" || typ == "custom_tool_call_output":
			side = "user"
		case (typ == "" || typ == "message") && (role == "assistant" || role == "user"):
			if role == "assistant" {
				side = "model"
			} else {
				side = "user"
			}
		}
		if side == "model" && lastSide != "model" {
			turns++
		}
		if side != "" {
			lastSide = side
		}
	}
	return turns
}

func TestRequestPluginLifecycleListOptionsAndType61Rejection(t *testing.T) {
	_, engine, root, admin := setupRequestPluginControllerTest(t)
	cleanupTaskPluginControllerRuntime(t, historyGuardKey)
	cleanupTaskPluginControllerRuntime(t, "task-only-probe")

	// Upload a task-only plugin to contrast with the pure request-processing plugin.
	rec, resp := performAPIRequest(t, engine, root, http.MethodPost, "/api/plugin/task", map[string]any{
		"source":  taskPluginControllerTestSource("task-only-probe", "1.0.0"),
		"enabled": true,
	})
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"], rec.Body.String())

	hgSource := loadHistoryGuardFixture(t)

	// 1. Upload real history_guard_v0_2_0.js via POST /api/plugin/task.
	rec, resp = performAPIRequest(t, engine, root, http.MethodPost, "/api/plugin/task", map[string]any{
		"source":  hgSource,
		"enabled": true,
		"remark":  "history guard fixture",
	})
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"], rec.Body.String())
	uploadData := resp["data"].(map[string]any)
	assert.Equal(t, false, uploadData["task"])
	assert.Equal(t, true, uploadData["transform"])
	assert.Equal(t, []any{"outbound", "egress"}, uploadData["transform_hooks"])
	assert.NotNil(t, uploadData["config_schema"])

	// 2. ListTaskPlugins returns capability flags and config_schema.
	rec, resp = performAPIRequest(t, engine, root, http.MethodGet, "/api/plugin/task", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"])
	items := resp["data"].([]any)
	var hgItem map[string]any
	for _, entry := range items {
		m := entry.(map[string]any)
		meta := m["meta"].(map[string]any)
		if meta["key"] == historyGuardKey {
			hgItem = m
			break
		}
	}
	require.NotNil(t, hgItem)
	assert.Equal(t, false, hgItem["task"])
	assert.Equal(t, true, hgItem["transform"])
	assert.Equal(t, []any{"outbound", "egress"}, hgItem["transform_hooks"])
	assert.NotNil(t, hgItem["config_schema"])

	// 3. GetTaskPluginOptions (with TaskPluginBind permission) includes history-guard
	//    and keeps returning it even when TaskPluginEnabled master switch is false.
	require.NoError(t, authz.SetUserPermissions(admin.Id, authz.PermissionsMap{
		authz.ResourceTaskPlugin: {authz.ActionBind: true},
	}))

	findOption := func(list []any, key string) map[string]any {
		for _, entry := range list {
			m := entry.(map[string]any)
			if m["key"] == key {
				return m
			}
		}
		return nil
	}

	rec, resp = performAPIRequest(t, engine, admin, http.MethodGet, "/api/task_plugin_options", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"])
	opts := resp["data"].([]any)
	hgOpt := findOption(opts, historyGuardKey)
	require.NotNil(t, hgOpt)
	assert.Equal(t, "0.2.0", hgOpt["version"])
	assert.Equal(t, false, hgOpt["task"])
	assert.Equal(t, true, hgOpt["transform"])
	assert.Equal(t, []any{"outbound", "egress"}, hgOpt["transform_hooks"])
	assert.NotNil(t, hgOpt["config_schema"])
	require.NotNil(t, findOption(opts, "task-only-probe"))

	jsplugin.DefaultRegistry.SetEnabled(false)
	rec, resp = performAPIRequest(t, engine, admin, http.MethodGet, "/api/task_plugin_options", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"])
	optsOff := resp["data"].([]any)
	hgOptOff := findOption(optsOff, historyGuardKey)
	require.NotNil(t, hgOptOff, "request-processing plugins must stay listed when TaskPluginEnabled=false")
	assert.Equal(t, false, hgOptOff["task"])
	assert.Equal(t, true, hgOptOff["transform"])
	assert.Nil(t, findOption(optsOff, "task-only-probe"), "task-only plugins must be omitted when TaskPluginEnabled=false")
	jsplugin.DefaultRegistry.SetEnabled(true)

	// 4. Reject binding a pure request-processing plugin to a type-61 TaskPlugin channel.
	settingStr := fmt.Sprintf(`{"task_plugin_key":%q}`, historyGuardKey)
	baseURL := "https://example.com"
	err := validateChannel(&model.Channel{
		Name:    "invalid-type61",
		Type:    constant.ChannelTypeTaskPlugin,
		Key:     "sk-test",
		BaseURL: &baseURL,
		Setting: &settingStr,
	}, true)
	require.Error(t, err)
	assert.Contains(t, err.Error(), historyGuardKey)

	// 5. Disable, verify omitted from options, upload v0.2.1 & activate, verify active.
	rec, resp = performAPIRequest(t, engine, root, http.MethodPost, "/api/plugin/task/"+historyGuardKey+"/status", map[string]any{
		"enabled": false,
	})
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"])

	rec, resp = performAPIRequest(t, engine, admin, http.MethodGet, "/api/task_plugin_options", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Nil(t, findOption(resp["data"].([]any), historyGuardKey))

	hgSourceV21 := strings.Replace(hgSource, `version:"0.2.0"`, `version:"0.2.1"`, 1)
	require.NotEqual(t, hgSource, hgSourceV21)
	rec, resp = performAPIRequest(t, engine, root, http.MethodPost, "/api/plugin/task", map[string]any{
		"source":  hgSourceV21,
		"enabled": false,
	})
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"])

	rec, resp = performAPIRequest(t, engine, root, http.MethodPost, "/api/plugin/task/"+historyGuardKey+"/activate", map[string]any{
		"version": "0.2.1",
	})
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"])

	rec, resp = performAPIRequest(t, engine, admin, http.MethodGet, "/api/task_plugin_options", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	hgOptV21 := findOption(resp["data"].([]any), historyGuardKey)
	require.NotNil(t, hgOptV21)
	assert.Equal(t, "0.2.1", hgOptV21["version"])
}

func TestRequestPluginInstancesCRUDValidationAndPrivacy(t *testing.T) {
	db, engine, root, admin := setupRequestPluginControllerTest(t)
	cleanupTaskPluginControllerRuntime(t, historyGuardKey)
	cleanupTaskPluginControllerRuntime(t, "scoped_transform")

	_, err := jsplugin.DefaultRegistry.Register(loadHistoryGuardFixture(t), jsplugin.Options{})
	require.NoError(t, err)

	const scopedSource = `
export const meta = {
  apiVersion: 1,
  key: "scoped_transform",
  name: { en: "Scoped Guard", zh: "范围守卫" },
  version: "1.0.0",
  author: { name: "Test" },
  scope: { models: ["gpt-5"], channelTypes: [1] },
  configSchema: {
    type: "object",
    properties: {
      secret_tag: { type: "string", title: "Tag", default: "default-secret" }
    }
  }
};
export function outbound() { return { action: "continue" }; }
`
	_, err = jsplugin.DefaultRegistry.Register(scopedSource, jsplugin.Options{})
	require.NoError(t, err)

	// Non-root admin cannot PUT /api/request_plugin/instances.
	rec, resp := performAPIRequest(t, engine, admin, http.MethodPut, "/api/request_plugin/instances", map[string]any{
		"instances": []any{},
	})
	assert.Equal(t, false, resp["success"], rec.Body.String())

	// Root PUT rejects invalid validateConfig (window_actions + keep_actions >= max_turns).
	rec, resp = performAPIRequest(t, engine, root, http.MethodPut, "/api/request_plugin/instances", map[string]any{
		"instances": []map[string]any{{
			"name":    "Invalid HG",
			"plugin":  historyGuardKey,
			"enabled": true,
			"global":  false,
			"config": map[string]any{
				"max_turns":      50,
				"window_actions": 40,
				"keep_actions":   10,
			},
		}},
	})
	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Equal(t, false, resp["success"])
	assert.Contains(t, resp["message"], "window_actions + keep_actions")

	// Root PUT rejects unknown enabled plugin.
	rec, resp = performAPIRequest(t, engine, root, http.MethodPut, "/api/request_plugin/instances", map[string]any{
		"instances": []map[string]any{{
			"name":    "Unknown Plugin",
			"plugin":  "no_such_plugin",
			"enabled": true,
		}},
	})
	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Equal(t, false, resp["success"])

	// Root PUT rejects unconfirmed/mismatched plugin_scope.
	rec, resp = performAPIRequest(t, engine, root, http.MethodPut, "/api/request_plugin/instances", map[string]any{
		"instances": []map[string]any{{
			"name":    "Bad Scope",
			"plugin":  "scoped_transform",
			"enabled": true,
			"plugin_scope": map[string]any{
				"models":        []string{"claude-sonnet-4"},
				"channel_types": []int{14},
			},
		}},
	})
	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Equal(t, false, resp["success"])

	// Root PUT succeeds with schema defaults applied and global=false preserved.
	rec, resp = performAPIRequest(t, engine, root, http.MethodPut, "/api/request_plugin/instances", map[string]any{
		"instances": []map[string]any{
			{
				"name":    "History Guard Default",
				"plugin":  historyGuardKey,
				"enabled": true,
				"global":  false,
				"config":  map[string]any{},
			},
			{
				"name":    "Scoped Instance",
				"plugin":  "scoped_transform",
				"enabled": true,
				"plugin_scope": map[string]any{
					"models":        []string{"gpt-5"},
					"channel_types": []int{1},
				},
			},
		},
	})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	require.Equal(t, true, resp["success"])

	data := resp["data"].(map[string]any)
	savedList := data["instances"].([]any)
	require.Len(t, savedList, 2)
	hgSaved := savedList[0].(map[string]any)
	assert.True(t, strings.HasPrefix(hgSaved["id"].(string), "rp_"))
	assert.Equal(t, false, hgSaved["global"])
	hgCfg := hgSaved["config"].(map[string]any)
	assert.Equal(t, true, hgCfg["enabled"])
	assert.Equal(t, true, hgCfg["guard_turns"])
	assert.Equal(t, float64(100), hgCfg["max_turns"])
	assert.Equal(t, float64(84), hgCfg["window_actions"])
	assert.Equal(t, float64(6), hgCfg["keep_actions"])

	// Verify DB persistence.
	var option model.Option
	require.NoError(t, db.Where("`key` = ?", request_plugin_setting.InstancesOption).First(&option).Error)
	assert.Contains(t, option.Value, hgSaved["id"].(string))

	// GET /api/request_plugin/instances: Root sees full config.
	rec, resp = performAPIRequest(t, engine, root, http.MethodGet, "/api/request_plugin/instances", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"])
	rootList := resp["data"].(map[string]any)["instances"].([]any)
	require.Len(t, rootList, 2)
	assert.NotNil(t, rootList[0].(map[string]any)["config"])
	assert.Equal(t, "default-secret", rootList[1].(map[string]any)["config"].(map[string]any)["secret_tag"])

	// Admin WITHOUT TaskPluginBind gets 403 Forbidden.
	require.NoError(t, authz.SetUserPermissions(admin.Id, authz.PermissionsMap{
		authz.ResourceTaskPlugin: {authz.ActionBind: false},
	}))
	rec, resp = performAPIRequest(t, engine, admin, http.MethodGet, "/api/request_plugin/instances", nil)
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.Equal(t, false, resp["success"])

	// Admin WITH TaskPluginBind gets instances with config == nil on every item.
	require.NoError(t, authz.SetUserPermissions(admin.Id, authz.PermissionsMap{
		authz.ResourceTaskPlugin: {authz.ActionBind: true},
	}))
	rec, resp = performAPIRequest(t, engine, admin, http.MethodGet, "/api/request_plugin/instances", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"])
	adminList := resp["data"].(map[string]any)["instances"].([]any)
	require.Len(t, adminList, 2)
	for _, entry := range adminList {
		assert.Nil(t, entry.(map[string]any)["config"], "non-root must never receive instance config")
	}

	// Ensure in-memory store was not mutated by admin redaction.
	stored := request_plugin_setting.GetInstances()
	require.Len(t, stored, 2)
	assert.NotEmpty(t, stored[0].Config)
}

func TestRequestPluginDryRunHistoryGuard100Turns(t *testing.T) {
	db, engine, root, admin := setupRequestPluginControllerTest(t)
	cleanupTaskPluginControllerRuntime(t, historyGuardKey)

	_, err := jsplugin.DefaultRegistry.Register(loadHistoryGuardFixture(t), jsplugin.Options{})
	require.NoError(t, err)

	// Non-root admin is blocked by RootAuth.
	rec, resp := performAPIRequest(t, engine, admin, http.MethodPost, "/api/request_plugin/dry_run", map[string]any{
		"format": "openai_responses",
		"path":   "/v1/responses",
		"model":  "gpt-5",
		"body":   map[string]any{"model": "gpt-5", "input": []any{}},
	})
	assert.Equal(t, false, resp["success"], rec.Body.String())

	// Root runs 100-turn payload with draft history-guard instance (no channel_id).
	payload := buildResponsesTurnsPayload(t, 100)
	rec, resp = performAPIRequest(t, engine, root, http.MethodPost, "/api/request_plugin/dry_run", map[string]any{
		"format": "openai_responses",
		"path":   "/v1/responses",
		"model":  "gpt-5",
		"body":   payload,
		"instance": map[string]any{
			"name":    "History Guard Preview",
			"plugin":  historyGuardKey,
			"enabled": true,
			"config":  map[string]any{},
		},
	})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	require.Equal(t, true, resp["success"])

	result := resp["data"].(map[string]any)
	assert.Nil(t, result["rejected"])
	assert.Nil(t, result["failed"])

	steps := result["steps"].([]any)
	require.Len(t, steps, 2)
	outboundStep := steps[0].(map[string]any)
	assert.Equal(t, "outbound", outboundStep["stage"])
	assert.Equal(t, "continue", outboundStep["action"])
	findings := outboundStep["findings"].([]any)
	require.Len(t, findings, 1)
	assert.Equal(t, "history.turns_removed", findings[0].(map[string]any)["rule"])
	assert.Equal(t, float64(84), findings[0].(map[string]any)["count"])

	egressStep := steps[1].(map[string]any)
	assert.Equal(t, "egress", egressStep["stage"])
	assert.Equal(t, "continue", egressStep["action"])

	outBody := result["body"].(map[string]any)
	outInput := outBody["input"].([]any)
	assert.Equal(t, 16, countResponsesModelTurns(outInput), "100 turns with window_actions=84 should compact to 16 native turns")
	firstMsg := outInput[0].(map[string]any)
	assert.Contains(t, firstMsg["content"], "[HISTORY_FREEZE_V1]")

	// Also test dry_run with channel_id bound to saved instance.
	request_plugin_setting.SetInstances([]request_plugin_setting.Instance{{
		ID:      "rp_hg_saved",
		Name:    "Saved HG",
		Plugin:  historyGuardKey,
		Enabled: true,
		Global:  false,
		Config:  json.RawMessage(`{"enabled":true,"guard_turns":true,"max_turns":100,"window_actions":84,"keep_actions":6}`),
	}})
	chSetting := `{"request_plugins":["rp_hg_saved"]}`
	channel := model.Channel{
		Name:    "openai-hg",
		Type:    constant.ChannelTypeOpenAI,
		Key:     "sk-test",
		Status:  common.ChannelStatusEnabled,
		Setting: &chSetting,
	}
	require.NoError(t, db.Create(&channel).Error)

	rec, resp = performAPIRequest(t, engine, root, http.MethodPost, "/api/request_plugin/dry_run", map[string]any{
		"format":     "openai_responses",
		"path":       "/v1/responses",
		"model":      "gpt-5",
		"channel_id": channel.Id,
		"body":       payload,
	})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	require.Equal(t, true, resp["success"])
	chResult := resp["data"].(map[string]any)
	assert.Equal(t, 16, countResponsesModelTurns(chResult["body"].(map[string]any)["input"].([]any)))
}

func TestChannelRequestPluginBindingValidationAndAuthz(t *testing.T) {
	db, engine, _, admin := setupRequestPluginControllerTest(t)

	request_plugin_setting.SetInstances([]request_plugin_setting.Instance{
		{
			ID:      "rp_a",
			Name:    "Plugin A",
			Plugin:  historyGuardKey,
			Enabled: true,
			Global:  false,
			Config:  json.RawMessage(`{}`),
		},
		{
			ID:      "rp_b",
			Name:    "Plugin B",
			Plugin:  historyGuardKey,
			Enabled: true,
			Global:  false,
			Config:  json.RawMessage(`{}`),
		},
		{
			ID:      "rp_scoped",
			Name:    "Scoped Plugin",
			Plugin:  "scoped_transform",
			Enabled: true,
			PluginScope: &request_plugin_setting.Scope{
				Models:       []string{"gpt-5"},
				ChannelTypes: []int{constant.ChannelTypeOpenAI},
			},
			Config: json.RawMessage(`{}`),
		},
	})

	// Valid ordered IDs accepted on OpenAI, Mistral, and OA2 channels.
	validSetting := `{"request_plugins":["rp_b","rp_a"]}`
	for _, tc := range []struct {
		name        string
		channelType int
		key         string
	}{
		{name: "OpenAI", channelType: constant.ChannelTypeOpenAI, key: "sk-openai"},
		{name: "Mistral", channelType: constant.ChannelTypeMistral, key: "sk-mistral"},
		{name: "OA2", channelType: constant.ChannelTypeOA2, key: ""},
	} {
		t.Run("accept_"+tc.name, func(t *testing.T) {
			err := validateChannel(&model.Channel{
				Name:    tc.name,
				Type:    tc.channelType,
				Key:     tc.key,
				Setting: &validSetting,
			}, true)
			require.NoError(t, err)
		})
	}

	// Reject unknown ID, duplicate ID, and plugin_scope instance.
	for _, tc := range []struct {
		name    string
		setting string
	}{
		{name: "unknown_id", setting: `{"request_plugins":["rp_missing"]}`},
		{name: "duplicate_id", setting: `{"request_plugins":["rp_a","rp_a"]}`},
		{name: "plugin_scope_instance", setting: `{"request_plugins":["rp_scoped"]}`},
	} {
		t.Run("reject_"+tc.name, func(t *testing.T) {
			s := tc.setting
			err := validateChannel(&model.Channel{
				Name:    tc.name,
				Type:    constant.ChannelTypeOpenAI,
				Key:     "sk-test",
				Setting: &s,
			}, true)
			require.Error(t, err)
		})
	}

	// Verify channel:sensitive_write guards changing setting.request_plugins on PUT /api/channel/.
	initialSetting := `{"request_plugins":["rp_a"]}`
	channel := model.Channel{
		Name:    "authz-channel",
		Type:    constant.ChannelTypeOpenAI,
		Key:     "sk-secret",
		Models:  "gpt-5",
		Group:   "default",
		Status:  common.ChannelStatusEnabled,
		Setting: &initialSetting,
	}
	require.NoError(t, db.Create(&channel).Error)

	updatedSetting := `{"request_plugins":["rp_a","rp_b"]}`
	patch := PatchChannel{Channel: channel}
	patch.Setting = &updatedSetting
	assert.True(t, channelHasSensitiveChanges(&patch, &channel, map[string]any{"setting": updatedSetting}))

	// Admin with ChannelWrite only (no ChannelSensitiveWrite) is rejected.
	require.NoError(t, authz.SetUserPermissions(admin.Id, authz.PermissionsMap{
		authz.ResourceChannel: {
			authz.ActionWrite:          true,
			authz.ActionSensitiveWrite: false,
		},
	}))
	rec, resp := performAPIRequest(t, engine, admin, http.MethodPut, "/api/channel/", map[string]any{
		"id":      channel.Id,
		"setting": updatedSetting,
	})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, false, resp["success"])
	assert.Equal(t, i18n.T(nil, i18n.MsgAuthInsufficientPrivilege), resp["message"])

	var reloaded model.Channel
	require.NoError(t, db.First(&reloaded, channel.Id).Error)
	assert.Equal(t, initialSetting, *reloaded.Setting)

	// Admin WITH ChannelSensitiveWrite succeeds.
	require.NoError(t, authz.SetUserPermissions(admin.Id, authz.PermissionsMap{
		authz.ResourceChannel: {
			authz.ActionWrite:          true,
			authz.ActionSensitiveWrite: true,
		},
	}))
	rec, resp = performAPIRequest(t, engine, admin, http.MethodPut, "/api/channel/", map[string]any{
		"id":      channel.Id,
		"setting": updatedSetting,
	})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, true, resp["success"], rec.Body.String())

	require.NoError(t, db.First(&reloaded, channel.Id).Error)
	assert.Equal(t, updatedSetting, *reloaded.Setting)
}

func TestUpdateOptionRejectsRequestPluginInstancesOption(t *testing.T) {
	_, engine, root, _ := setupRequestPluginControllerTest(t)

	rec, resp := performAPIRequest(t, engine, root, http.MethodPut, "/api/option/", map[string]any{
		"key":   request_plugin_setting.InstancesOption,
		"value": `[{"id":"rp_injected","name":"Injected","plugin":"foo","enabled":true,"global":true}]`,
	})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, false, resp["success"])
	assert.Empty(t, request_plugin_setting.GetInstances())
}

func TestSyncTaskPluginsTracksUnloadedPluginsForFailClosed(t *testing.T) {
	setupRequestPluginControllerTest(t)
	cleanupTaskPluginControllerRuntime(t, "broken_transform")

	require.NoError(t, model.SaveTaskPlugin(&model.TaskPlugin{
		Key:        "broken_transform",
		APIVersion: 1,
		Version:    "1.0.0",
		Source:     model.LongText(`export const meta = { invalid syntax`),
		SourceHash: "broken-hash",
		Enabled:    true,
	}))
	require.NoError(t, SyncTaskPluginsOnceContext(context.Background()))

	request_plugin_setting.SetInstances([]request_plugin_setting.Instance{{
		ID:      "rp_broken",
		Name:    "Broken",
		Plugin:  "broken_transform",
		Enabled: true,
		Global:  true,
		Config:  json.RawMessage(`{}`),
	}})
	plan := requestplugin.NewPlan()
	require.NotNil(t, plan, "unloaded enabled plugin must still enter plan to fail closed")
	outcome := plan.Run(context.Background(), requestplugin.Call{
		Stage:  requestplugin.StageOutbound,
		Format: "openai",
		Path:   "/v1/chat/completions",
		Model:  "gpt-5",
		Body:   []byte(`{"model":"gpt-5","messages":[]}`),
	})
	require.NotNil(t, outcome.Failed)
	assert.Equal(t, "unavailable", outcome.Failed.Class)
}

func TestDryRunEndpointSupportsReplyAndReasoningEffort(t *testing.T) {
	_, engine, root, _ := setupRequestPluginControllerTest(t)
	cleanupTaskPluginControllerRuntime(t, "wave2a_dryrun_probe")

	const probeSrc = `
export const meta = {
	apiVersion: 1,
	key: "wave2a_dryrun_probe",
	name: "Wave2A DryRun Probe",
	version: "1.0.0",
	author: { name: "Test" }
};
export function request(ctx, req) {
	return { action: "continue", effects: [{ type: "reasoning.set", effort: "high" }] };
}
export function reply(ctx, res) {
	const text = res.outputs[0].text;
	if (text.includes("BAN")) {
		return { action: "stop", code: "reply.banned", message: "Blocked in dry run" };
	}
	const i = text.indexOf("PII");
	if (i >= 0) {
		return { action: "continue", mask: [{ index: 0, start: i, end: i + 3, category: "pii" }] };
	}
	return { action: "continue" };
}
`
	_, err := jsplugin.DefaultRegistry.Register(probeSrc, jsplugin.Options{})
	require.NoError(t, err)

	// Masked reply + reasoning_effort populated.
	rec, resp := performAPIRequest(t, engine, root, http.MethodPost, "/api/request_plugin/dry_run", map[string]any{
		"format": "openai",
		"model":  "gpt-5",
		"body":   map[string]any{"model": "gpt-5", "messages": []map[string]any{{"role": "user", "content": "hi"}}},
		"reply":  "hello PII world",
		"instance": map[string]any{
			"name":   "Probe",
			"plugin": "wave2a_dryrun_probe",
			"config": map[string]any{},
		},
	})
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, true, resp["success"], rec.Body.String())
	data := resp["data"].(map[string]any)
	assert.Equal(t, "high", data["reasoning_effort"])
	replyObj := data["reply"].(map[string]any)
	assert.Equal(t, "hello *** world", replyObj["text"])
	assert.Nil(t, replyObj["stopped"])

	// Oversized reply (> 16 KiB) rejected with 400.
	recBig, respBig := performAPIRequest(t, engine, root, http.MethodPost, "/api/request_plugin/dry_run", map[string]any{
		"format": "openai",
		"model":  "gpt-5",
		"body":   map[string]any{"model": "gpt-5", "messages": []map[string]any{{"role": "user", "content": "hi"}}},
		"reply":  strings.Repeat("a", maxRequestPluginDryRunReplyBytes+1),
	})
	assert.Equal(t, http.StatusBadRequest, recBig.Code)
	assert.Equal(t, false, respBig["success"])
}

func TestUploadTaskPluginValidatesMarketplaceIndexURL(t *testing.T) {
	_, engine, root, _ := setupRequestPluginControllerTest(t)
	cleanupTaskPluginControllerRuntime(t, "mp_url_probe")

	const src = `
export const meta = {
	apiVersion: 1,
	key: "mp_url_probe",
	name: "Marketplace Probe",
	version: "1.0.0",
	author: { name: "Test" }
};
export function ingress() { return { action: "continue" }; }
`
	// Unlisted marketplace_index_url is rejected.
	rec, resp := performAPIRequest(t, engine, root, http.MethodPost, "/api/plugin/task", map[string]any{
		"source":                src,
		"marketplace_index_url": "https://evil.example/index.json",
	})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, false, resp["success"])
	assert.Contains(t, resp["message"], "marketplace source")

	// Conflicting snake_case and camelCase values rejected.
	rec, resp = performAPIRequest(t, engine, root, http.MethodPost, "/api/plugin/task", map[string]any{
		"source":                src,
		"marketplace_index_url": "https://www.newapi.ai/api/v1/plugins/index.json",
		"marketplaceIndexUrl":   "https://raw.githubusercontent.com/QuantumNous/new-api-plugins/main/index.json",
	})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, false, resp["success"])

	// Configured marketplace URL (camelCase) succeeds.
	rec, resp = performAPIRequest(t, engine, root, http.MethodPost, "/api/plugin/task", map[string]any{
		"source":              src,
		"marketplaceIndexUrl": "https://www.newapi.ai/api/v1/plugins/index.json",
	})
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, true, resp["success"], rec.Body.String())
}

func TestRelayIngressRejectRecordsChannelZeroErrorLogWithZeroBilling(t *testing.T) {
	db, _, root, _ := setupRequestPluginControllerTest(t)
	cleanupTaskPluginControllerRuntime(t, "ingress_reject_probe")

	prevErrorLog := constant.ErrorLogEnabled
	constant.ErrorLogEnabled = true
	t.Cleanup(func() { constant.ErrorLogEnabled = prevErrorLog })

	const rejectSrc = `
export const meta = {
	apiVersion: 1,
	key: "ingress_reject_probe",
	name: { en: "Ingress Reject Probe" },
	version: "1.0.0",
	author: { name: "Test" }
};
export function ingress(ctx, req) {
	return {
		action: "reject",
		code: "ingress.blocked",
		message: "Blocked before billing",
		findings: [{ rule: "blocked.rule", category: "policy", count: 1 }]
	};
}
`
	_, err := jsplugin.DefaultRegistry.Register(rejectSrc, jsplugin.Options{})
	require.NoError(t, err)
	request_plugin_setting.SetInstances([]request_plugin_setting.Instance{{
		ID:      "rp_ing_rej",
		Name:    "Ingress Reject",
		Plugin:  "ingress_reject_probe",
		Enabled: true,
		Global:  true,
		Config:  json.RawMessage(`{}`),
	}})

	require.NoError(t, db.Model(&model.User{}).Where("id = ?", root.Id).Update("quota", 10000).Error)

	body := []byte(`{"model":"gpt-4o","messages":[{"role":"user","content":"hello"}]}`)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/chat/completions", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	common.SetContextKey(c, constant.ContextKeyOriginalModel, "gpt-4o")
	common.SetContextKey(c, constant.ContextKeyUsingGroup, "default")
	common.SetContextKey(c, constant.ContextKeyUserId, root.Id)
	c.Set("id", root.Id)
	c.Set("username", root.Username)
	c.Set("token_id", 1)
	c.Set("token_name", "tok")
	c.Set(common.RequestIdKey, "req-ingress-reject-1")

	Relay(c, "openai")

	assert.Equal(t, http.StatusBadRequest, rec.Code)
	assert.Contains(t, rec.Body.String(), "Blocked before billing")

	// Zero billing: user quota is untouched.
	var reloaded model.User
	require.NoError(t, db.First(&reloaded, root.Id).Error)
	assert.Equal(t, 10000, reloaded.Quota)

	// Error log recorded with channel_id = 0 and both public & admin request_plugins entries.
	var logs []model.Log
	require.NoError(t, db.Where("type = ?", model.LogTypeError).Find(&logs).Error)
	require.Len(t, logs, 1)
	assert.Equal(t, 0, logs[0].ChannelId)
	assert.Contains(t, logs[0].Other, `"request_plugins"`)
	assert.Contains(t, logs[0].Other, `"ingress.blocked"`)
	assert.Contains(t, logs[0].Other, `"admin_info"`)
	assert.Contains(t, logs[0].Other, `"rp_ing_rej"`)
}
