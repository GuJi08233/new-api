package middleware

import (
	"bytes"
	_ "embed"
	"fmt"
	"html/template"
	"net/http"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	appI18n "github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

//go:embed ip_ban_page.html
var ipBanPageTemplateSource string

var ipBanPageTemplate = template.Must(template.New("ip-ban-page").Parse(ipBanPageTemplateSource))

type ipBanPageData struct {
	Lang             string
	PageTitle        string
	SystemName       string
	Heading          string
	Description      string
	CurrentIPLabel   string
	ClientIP         string
	ReasonLabel      string
	Reason           string
	RestrictionLabel string
	RestrictionText  string
	ContactAdmin     string
	HasExpiry        bool
	ExpiresAt        int64
	ExpiresAtISO     string
}

func shouldRenderIPBanPage(c *gin.Context) bool {
	if c == nil || c.Request == nil {
		return false
	}
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		return false
	}
	return strings.Contains(strings.ToLower(c.GetHeader("Accept")), "text/html")
}

func renderIPBanPage(c *gin.Context, ban *model.IpBan) error {
	lang := appI18n.GetLangFromContext(c)
	systemName := strings.TrimSpace(common.SystemName)
	if systemName == "" {
		systemName = "New API"
	}
	reason := ""
	if ban != nil {
		reason = strings.TrimSpace(ban.Reason)
	}
	if reason == "" {
		reason = appI18n.T(c, appI18n.MsgRiskControlBlocked)
	}

	data := ipBanPageData{
		Lang:             lang,
		PageTitle:        appI18n.T(c, appI18n.MsgIPBanPageTitle, map[string]any{"SystemName": systemName}),
		SystemName:       systemName,
		Heading:          appI18n.T(c, appI18n.MsgIPBanPageHeading),
		Description:      appI18n.T(c, appI18n.MsgIPBanPageDescription),
		CurrentIPLabel:   appI18n.T(c, appI18n.MsgIPBanPageCurrentIP),
		ClientIP:         c.ClientIP(),
		ReasonLabel:      appI18n.T(c, appI18n.MsgIPBanPageReason),
		Reason:           reason,
		RestrictionLabel: appI18n.T(c, appI18n.MsgIPBanPageRestrictionPeriod),
		RestrictionText:  appI18n.T(c, appI18n.MsgIPBanPagePermanent),
		ContactAdmin:     appI18n.T(c, appI18n.MsgIPBanPageContactAdmin),
	}

	if ban != nil && ban.ExpiresAt > 0 {
		expiresAt := time.Unix(ban.ExpiresAt, 0)
		data.HasExpiry = true
		data.ExpiresAt = ban.ExpiresAt
		data.ExpiresAtISO = expiresAt.UTC().Format(time.RFC3339)
		data.RestrictionLabel = appI18n.T(c, appI18n.MsgIPBanPageUnblocksAt)
		data.RestrictionText = expiresAt.Local().Format("2006-01-02 15:04:05 MST")
	}

	var page bytes.Buffer
	if err := ipBanPageTemplate.Execute(&page, data); err != nil {
		return fmt.Errorf("execute ip ban page template: %w", err)
	}

	c.Header("Cache-Control", "no-store, max-age=0")
	c.Header("Content-Language", lang)
	c.Header("Pragma", "no-cache")
	c.Header("Referrer-Policy", "no-referrer")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	c.Data(http.StatusForbidden, "text/html; charset=utf-8", page.Bytes())
	return nil
}
