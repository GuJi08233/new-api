package controller

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFormatWaffoPancakeAmount_UsesDisplayPriceString(t *testing.T) {
	testCases := []struct {
		name     string
		amount   float64
		expected string
	}{
		{name: "whole amount", amount: 29, expected: "29.00"},
		{name: "decimal amount", amount: 29.9, expected: "29.90"},
		{name: "round half up to cents", amount: 29.999, expected: "30.00"},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			require.Equal(t, tc.expected, formatWaffoPancakeAmount(tc.amount))
		})
	}
}

func TestGetWaffoPancakePayMoney(t *testing.T) {
	originalUnitPrice := setting.WaffoPancakeUnitPrice
	originalQuotaDisplayType := operation_setting.GetGeneralSetting().QuotaDisplayType
	originalDiscounts := make(map[int]float64, len(operation_setting.GetPaymentSetting().AmountDiscount))
	for k, v := range operation_setting.GetPaymentSetting().AmountDiscount {
		originalDiscounts[k] = v
	}
	originalTopupGroupRatio := common.TopupGroupRatio2JSONString()

	t.Cleanup(func() {
		setting.WaffoPancakeUnitPrice = originalUnitPrice
		operation_setting.GetGeneralSetting().QuotaDisplayType = originalQuotaDisplayType
		operation_setting.GetPaymentSetting().AmountDiscount = originalDiscounts
		require.NoError(t, common.UpdateTopupGroupRatioByJSONString(originalTopupGroupRatio))
	})

	setting.WaffoPancakeUnitPrice = 2.5
	operation_setting.GetPaymentSetting().AmountDiscount = map[int]float64{
		10:                           0.8,
		int(common.QuotaPerUnit * 3): 0.5,
		20:                           0,
	}
	require.NoError(t, common.UpdateTopupGroupRatioByJSONString(`{"default":1,"vip":1.2}`))

	testCases := []struct {
		name             string
		amount           int64
		group            string
		quotaDisplayType string
		expected         float64
	}{
		{
			name:             "currency display applies unit price group ratio and discount",
			amount:           10,
			group:            "vip",
			quotaDisplayType: operation_setting.QuotaDisplayTypeUSD,
			expected:         24,
		},
		{
			name:             "tokens display converts quota to display units before pricing",
			amount:           int64(common.QuotaPerUnit * 3),
			group:            "vip",
			quotaDisplayType: operation_setting.QuotaDisplayTypeTokens,
			expected:         4.5,
		},
		{
			name:             "non-positive discount falls back to no discount",
			amount:           20,
			group:            "default",
			quotaDisplayType: operation_setting.QuotaDisplayTypeUSD,
			expected:         50,
		},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			operation_setting.GetGeneralSetting().QuotaDisplayType = tc.quotaDisplayType
			actual := getWaffoPancakePayMoney(tc.amount, tc.group)
			require.InDelta(t, tc.expected, actual, 0.000001)
		})
	}
}

func TestTopUpTokensModeNormalizationAndPricing(t *testing.T) {
	origDisplay := operation_setting.GetGeneralSetting().QuotaDisplayType
	origEpayPrice := operation_setting.Price
	origWaffoPrice := setting.WaffoUnitPrice
	origWaffoEnabled := setting.WaffoEnabled
	origWaffoMin := setting.WaffoMinTopUp
	origPancakePrice := setting.WaffoPancakeUnitPrice
	origPancakeMin := setting.WaffoPancakeMinTopUp
	origPancakeMerch := setting.WaffoPancakeMerchantID
	origPancakeKey := setting.WaffoPancakePrivateKey
	origPancakeProd := setting.WaffoPancakeProductID
	origStripePrice := setting.StripeUnitPrice
	origStripeMin := setting.StripeMinTopUp
	origTopupGroupRatio := common.TopupGroupRatio2JSONString()
	t.Cleanup(func() {
		operation_setting.GetGeneralSetting().QuotaDisplayType = origDisplay
		operation_setting.Price = origEpayPrice
		setting.WaffoUnitPrice = origWaffoPrice
		setting.WaffoEnabled = origWaffoEnabled
		setting.WaffoMinTopUp = origWaffoMin
		setting.WaffoPancakeUnitPrice = origPancakePrice
		setting.WaffoPancakeMinTopUp = origPancakeMin
		setting.WaffoPancakeMerchantID = origPancakeMerch
		setting.WaffoPancakePrivateKey = origPancakeKey
		setting.WaffoPancakeProductID = origPancakeProd
		setting.StripeUnitPrice = origStripePrice
		setting.StripeMinTopUp = origStripeMin
		require.NoError(t, common.UpdateTopupGroupRatioByJSONString(origTopupGroupRatio))
	})

	operation_setting.GetGeneralSetting().QuotaDisplayType = operation_setting.QuotaDisplayTypeTokens
	operation_setting.Price = 2.0
	setting.WaffoEnabled = true
	setting.WaffoUnitPrice = 2.0
	setting.WaffoMinTopUp = 1
	setting.WaffoPancakeUnitPrice = 2.0
	setting.WaffoPancakeMinTopUp = 1
	setting.WaffoPancakeMerchantID = "mer_test"
	setting.WaffoPancakePrivateKey = "key_test"
	setting.WaffoPancakeProductID = "prod_test"
	setting.StripeUnitPrice = 2.0
	setting.StripeMinTopUp = 1
	require.NoError(t, common.UpdateTopupGroupRatioByJSONString(`{"default":1}`))

	unit := int64(common.QuotaPerUnit)

	// Sub-unit token amounts normalize to 0 units and price to 0 (must never be clamped up to 1 unit).
	units, _, ok := normalizeTopUpUnits(10000)
	require.True(t, ok)
	assert.Equal(t, int64(0), units)
	assert.Equal(t, 0.0, getWaffoPayMoney(10000, "default"))
	assert.Equal(t, 0.0, getWaffoPancakePayMoney(10000, "default"))
	assert.Equal(t, 0.0, getPayMoney(10000, "default"))
	assert.Equal(t, 0.0, getStripePayMoney(10000, "default"))

	// Fractional token remainders (1.5 units) are truncated to 1 unit before pricing so charge matches credited quota.
	fractional := unit + unit/2
	units, display, ok := normalizeTopUpUnits(fractional)
	require.True(t, ok)
	assert.Equal(t, int64(1), units)
	assert.Equal(t, unit, display)
	assert.InDelta(t, 2.0, getWaffoPayMoney(fractional, "default"), 1e-6)
	assert.InDelta(t, 2.0, getWaffoPancakePayMoney(fractional, "default"), 1e-6)
	assert.InDelta(t, 2.0, getPayMoney(fractional, "default"), 1e-6)
	assert.InDelta(t, 2.0, getStripePayMoney(fractional, "default"), 1e-6)

	// HTTP endpoints reject sub-unit token requests in TOKENS mode instead of charging $0.02 for 1 full unit.
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.POST("/waffo/amount", RequestWaffoAmount)
	r.POST("/waffo/pay", RequestWaffoPay)
	r.POST("/pancake/amount", RequestWaffoPancakeAmount)
	r.POST("/pancake/pay", RequestWaffoPancakePay)
	r.POST("/stripe/pay", RequestStripePay)

	for _, path := range []string{"/waffo/amount", "/waffo/pay", "/pancake/amount", "/pancake/pay"} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"amount":10000}`))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(rec, req)
		require.Equal(t, http.StatusOK, rec.Code, path)
		assert.Contains(t, rec.Body.String(), "充值数量不能小于", path)
	}

	// Stripe accepts valid token quantities (>10000 tokens == 2 units) without tripping the 10000-unit upper cap.
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/stripe/pay", strings.NewReader(`{"amount":1000000,"payment_method":"stripe"}`))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.NotContains(t, rec.Body.String(), "充值数量不能大于 10000")
	assert.NotContains(t, rec.Body.String(), "充值数量不能小于")
}

