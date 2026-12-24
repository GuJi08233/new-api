package controller

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/relay/requestplugin"
	"github.com/QuantumNous/new-api/setting/request_plugin_setting"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type requestPluginInstancesRequest struct {
	Instances []request_plugin_setting.Instance `json:"instances"`
}

func GetRequestPluginInstances(c *gin.Context) {
	instances := request_plugin_setting.GetInstances()
	if instances == nil {
		instances = []request_plugin_setting.Instance{}
	}
	// Binding an instance to a channel needs no config, and a config may hold
	// credentials or internal policy rules configured by the root user.
	if c.GetInt("role") < common.RoleRootUser {
		for i := range instances {
			instances[i].Config = nil
		}
	}
	common.ApiSuccess(c, gin.H{"instances": instances})
}

// UpdateRequestPluginInstances replaces the instance list whole, in the order
// given. Each config is saved as the plugin validated it, with schema defaults.
func UpdateRequestPluginInstances(c *gin.Context) {
	var request requestPluginInstancesRequest
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "无效的参数"})
		return
	}
	instances, err := normalizeRequestPluginInstances(request.Instances)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": err.Error()})
		return
	}
	encoded, err := request_plugin_setting.MarshalInstances(instances)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": err.Error()})
		return
	}
	if err = model.UpdateOption(request_plugin_setting.InstancesOption, encoded); err != nil {
		common.ApiError(c, err)
		return
	}
	request_plugin_setting.SetInstances(instances)
	common.ApiSuccess(c, gin.H{"instances": instances})
}

// normalizeRequestPluginInstances validates an instance list and returns the
// normalized copy ready to persist: IDs filled in, names/models/groups cleaned,
// scopes confirmed, and plugin configs validated with schema defaults applied.
// An enabled instance requires an available transform plugin; a disabled
// instance may keep a removed or disabled plugin so other edits can still save.
func normalizeRequestPluginInstances(raw []request_plugin_setting.Instance) ([]request_plugin_setting.Instance, error) {
	instances, err := request_plugin_setting.ValidateInstances(raw)
	if err != nil {
		return nil, err
	}
	savedScopes := map[string]*request_plugin_setting.Scope{}
	for _, saved := range request_plugin_setting.GetInstances() {
		if saved.PluginScope != nil {
			savedScopes[saved.ID] = saved.PluginScope
		}
	}
	normalized := make([]request_plugin_setting.Instance, 0, len(instances))
	for _, instance := range instances {
		if instance.Plugin == "" {
			return nil, fmt.Errorf("request plugin instance %q must specify a plugin", instance.Name)
		}
		// Request processing does not follow the task plugin master switch.
		plugin, ok := jsplugin.DefaultRegistry.GetIgnoringMasterSwitch(instance.Plugin)
		if ok && !plugin.Meta.HasTransformPart() {
			return nil, fmt.Errorf("plugin %q has no request processing hooks", instance.Plugin)
		}
		if instance.PluginScope != nil {
			// The confirmed scope must match the plugin's current declared
			// scope, or keep the scope previously confirmed for this saved ID
			// so unrelated edits to the list can still be saved.
			var declared *jsplugin.TransformScope
			if ok {
				declared = plugin.Meta.Scope
			}
			saved := savedScopes[instance.ID]
			confirmsDeclared := declared != nil && instance.PluginScope.Equal(declared.Models, declared.ChannelTypes)
			keepsSaved := saved != nil && saved.Equal(instance.PluginScope.Models, instance.PluginScope.ChannelTypes)
			if !confirmsDeclared && !keepsSaved {
				return nil, fmt.Errorf("plugin %q changed where it runs; review its scope again before saving", instance.Plugin)
			}
			instance.Global, instance.Groups, instance.Models = false, []string{}, []string{}
			instance.PluginScope = instance.PluginScope.Clone()
		}
		if !ok {
			if instance.Enabled {
				return nil, fmt.Errorf("plugin %q is not installed or is turned off", instance.Plugin)
			}
			normalized = append(normalized, instance)
			continue
		}
		validatedConfig, err := plugin.ValidateConfig(instance.Config)
		if err != nil {
			return nil, fmt.Errorf("request plugin instance %q has an invalid config: %s", instance.Name, err.Error())
		}
		instance.Config = validatedConfig
		normalized = append(normalized, instance)
	}
	return normalized, nil
}

const maxRequestPluginDryRunReplyBytes = 16 << 10

type requestPluginDryRunRequest struct {
	Format    string                           `json:"format"`
	Path      string                           `json:"path"`
	Model     string                           `json:"model"`
	Group     string                           `json:"group"`
	ChannelID int                              `json:"channel_id"`
	Body      json.RawMessage                  `json:"body"`
	Reply     *string                          `json:"reply"`
	Instance  *request_plugin_setting.Instance `json:"instance"`
}

// DryRunRequestPlugin evaluates saved request plugin instances (or a single
// unsaved draft instance) across ingress, request, late ingress, outbound,
// egress, and optional reply without forwarding upstream or billing quota.
func DryRunRequestPlugin(c *gin.Context) {
	var request requestPluginDryRunRequest
	if err := common.DecodeJson(c.Request.Body, &request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "无效的参数"})
		return
	}
	var body map[string]any
	if strings.TrimSpace(request.Format) == "" || strings.TrimSpace(request.Model) == "" || common.Unmarshal(request.Body, &body) != nil || body == nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "试运行需要提供 format、model 和 JSON 对象格式的 body"})
		return
	}
	if request.Reply != nil && len(*request.Reply) > maxRequestPluginDryRunReplyBytes {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": fmt.Sprintf("试运行回复文本不能超过 %d 字节", maxRequestPluginDryRunReplyBytes)})
		return
	}
	path := strings.TrimSpace(request.Path)
	if path == "" {
		switch request.Format {
		case "openai_responses":
			path = "/v1/responses"
		case "claude":
			path = "/v1/messages"
		case "gemini":
			path = "/v1beta/models/" + request.Model + ":generateContent"
		default:
			path = "/v1/chat/completions"
		}
	}
	input := requestplugin.DryRunRequest{
		Format: request.Format,
		Path:   path,
		Model:  request.Model,
		Group:  request.Group,
		Body:   request.Body,
		Reply:  request.Reply,
		User:   jsplugin.TransformUser{ID: c.GetInt("id"), Username: c.GetString("username")},
	}
	if request.Instance != nil {
		instance := request.Instance.Clone()
		instance.Enabled = true
		if strings.TrimSpace(instance.Name) == "" {
			instance.Name = instance.Plugin
		}
		normalized, err := normalizeRequestPluginInstances([]request_plugin_setting.Instance{instance})
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": err.Error()})
			return
		}
		input.Instance = &normalized[0]
	}
	if request.ChannelID > 0 {
		channel, err := model.GetChannelById(request.ChannelID, false)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": "渠道不存在"})
			return
		}
		if err != nil {
			common.ApiError(c, err)
			return
		}
		input.Channel = &jsplugin.TransformChannel{ID: channel.Id, Type: channel.Type}
		input.Bound = channel.GetSetting().RequestPlugins
	} else if request.Instance != nil {
		channelType := constant.ChannelTypeOpenAI
		switch request.Format {
		case "claude":
			channelType = constant.ChannelTypeAnthropic
		case "gemini":
			channelType = constant.ChannelTypeGemini
		}
		input.Channel = &jsplugin.TransformChannel{ID: 0, Type: channelType}
	}
	result, err := requestplugin.DryRun(c.Request.Context(), input)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "message": err.Error()})
		return
	}
	common.ApiSuccess(c, result)
}
