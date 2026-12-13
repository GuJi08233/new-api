package controller

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
)

type startChannelRequestCaptureRequest struct {
	DurationSeconds int  `json:"duration_seconds"`
	MaxItems        int  `json:"max_items"`
	Clear           bool `json:"clear"`
}

type startVirtualRequestCaptureRequest struct {
	ModelName       string `json:"model_name"`
	DurationSeconds int    `json:"duration_seconds"`
	MaxItems        int    `json:"max_items"`
	Clear           bool   `json:"clear"`
	OnlySelf        *bool  `json:"only_self"`
}

func parseAndVerifyCaptureChannelID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		common.ApiErrorMsg(c, "invalid channel id")
		return 0, false
	}
	if _, err := model.GetChannelById(id, false); err != nil {
		common.ApiError(c, err)
		return 0, false
	}
	return id, true
}

func GetChannelRequestCapture(c *gin.Context) {
	id, ok := parseAndVerifyCaptureChannelID(c)
	if !ok {
		return
	}
	snapshot := service.GetChannelRequestCapture(id)
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    snapshot,
	})
}

func StartChannelRequestCapture(c *gin.Context) {
	id, ok := parseAndVerifyCaptureChannelID(c)
	if !ok {
		return
	}
	var req startChannelRequestCaptureRequest
	if c.Request != nil && c.Request.Body != nil {
		if err := common.DecodeJson(c.Request.Body, &req); err != nil && !errors.Is(err, io.EOF) {
			common.ApiErrorMsg(c, "invalid request body: "+err.Error())
			return
		}
	}
	var duration time.Duration
	if req.DurationSeconds > 0 {
		duration = time.Duration(req.DurationSeconds) * time.Second
	}
	snapshot := service.StartChannelRequestCapture(id, duration, req.MaxItems, req.Clear)
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    snapshot,
	})
}

func StopChannelRequestCapture(c *gin.Context) {
	id, ok := parseAndVerifyCaptureChannelID(c)
	if !ok {
		return
	}
	snapshot := service.StopChannelRequestCapture(id)
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    snapshot,
	})
}

func ClearChannelRequestCapture(c *gin.Context) {
	id, ok := parseAndVerifyCaptureChannelID(c)
	if !ok {
		return
	}
	snapshot := service.ClearChannelRequestCapture(id)
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    snapshot,
	})
}

func GetVirtualRequestCapture(c *gin.Context) {
	snapshot := service.GetVirtualRequestCapture()
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    snapshot,
	})
}

func StartVirtualRequestCapture(c *gin.Context) {
	var req startVirtualRequestCaptureRequest
	if c.Request != nil && c.Request.Body != nil {
		if err := common.DecodeJson(c.Request.Body, &req); err != nil && !errors.Is(err, io.EOF) {
			common.ApiErrorMsg(c, "invalid request body: "+err.Error())
			return
		}
	}
	var duration time.Duration
	if req.DurationSeconds > 0 {
		duration = time.Duration(req.DurationSeconds) * time.Second
	}
	onlySelf := true
	if req.OnlySelf != nil {
		onlySelf = *req.OnlySelf
	}
	snapshot := service.StartVirtualRequestCapture(
		c.GetInt("id"),
		req.ModelName,
		duration,
		req.MaxItems,
		req.Clear,
		onlySelf,
	)
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    snapshot,
	})
}

func StopVirtualRequestCapture(c *gin.Context) {
	snapshot := service.StopVirtualRequestCapture()
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    snapshot,
	})
}

func ClearVirtualRequestCapture(c *gin.Context) {
	snapshot := service.ClearVirtualRequestCapture()
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "",
		"data":    snapshot,
	})
}
