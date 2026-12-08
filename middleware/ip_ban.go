package middleware

import (
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/types"

	"github.com/gin-gonic/gin"
)

// 动态 IP 封禁的完整校验在 Distribute 里执行,但有两类入口不经过它:
// 只挂了 TokenAuth 的模型列表路由,以及注册、验证码与前端页面入口——
// 被封禁的地址照样能在那里刷号、刷邮件或浏览页面。以下中间件补上这段作用域,
// 只做封禁匹配(纯内存,未命中零开销),不涉及黑名单与实时防护。
//
// 有意放行登录、找回密码与 OAuth 入口:那是出问题时把自己救回来的路径,
// 封禁不该把管理员锁在控制台外面。

// IpBanGuard 用于中转路由,返回 OpenAI 风格的错误体。
// 应注册在 TokenAuth 之后,这样全局白名单账号能凭身份豁免。
func IpBanGuard() func(c *gin.Context) {
	return func(c *gin.Context) {
		if ban := service.MatchAndHandleIpBan(c); ban == nil {
			c.Next()
			return
		}
		abortWithOpenAiMessage(c, http.StatusForbidden,
			i18n.T(c, i18n.MsgRiskControlBlocked), types.ErrorCodeAccessDenied)
	}
}

// IpBanGuardApi 用于控制台接口,返回 {success, message} 响应体；
// 若浏览器以 Accept: text/html 直接访问 GET 接口，则渲染规范的 HTML 封禁页。
func IpBanGuardApi() func(c *gin.Context) {
	return func(c *gin.Context) {
		ban := service.MatchAndHandleIpBan(c)
		if ban == nil {
			c.Next()
			return
		}
		if shouldRenderIPBanPage(c) {
			if err := renderIPBanPage(c, ban); err == nil {
				c.Abort()
				return
			} else {
				common.SysLog("failed to render ip ban page: " + err.Error())
			}
		}
		c.JSON(http.StatusForbidden, gin.H{
			"success": false,
			"message": i18n.T(c, i18n.MsgRiskControlBlocked),
		})
		c.Abort()
	}
}

// IpBanGuardWeb 用于前端页面路由（NoRoute HTML 响应），对被封禁 IP 渲染友好的 403 封禁页，
// 同时明确放行登录、找回密码、OAuth 回调与前端静态资源，避免将管理员或登录页锁死。
func IpBanGuardWeb() func(c *gin.Context) {
	return func(c *gin.Context) {
		if !shouldRenderIPBanPage(c) || isIpBanWebBypassPath(c.Request.URL.Path) {
			c.Next()
			return
		}
		ban := service.MatchAndHandleIpBan(c)
		if ban == nil {
			c.Next()
			return
		}
		if err := renderIPBanPage(c, ban); err == nil {
			c.Abort()
			return
		} else {
			common.SysLog("failed to render ip ban page: " + err.Error())
		}
		c.String(http.StatusForbidden, i18n.T(c, i18n.MsgRiskControlBlocked))
		c.Abort()
	}
}

func isIpBanWebBypassPath(path string) bool {
	if path == "/login" || strings.HasPrefix(path, "/login/") ||
		path == "/reset" || strings.HasPrefix(path, "/reset/") ||
		path == "/oauth" || strings.HasPrefix(path, "/oauth/") ||
		strings.HasPrefix(path, "/assets/") ||
		strings.HasPrefix(path, "/api/") ||
		strings.HasPrefix(path, "/v1") {
		return true
	}
	return false
}
