package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestWorldStepBounds(t *testing.T) {
	for _, i := range []int{MaxSteps + 1, 60, math.MaxInt, 0, -1} {
		assert.Empty(t, StepOf(i))
	}
}
