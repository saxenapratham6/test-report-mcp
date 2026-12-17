package cart

import (
	"errors"
	"math"
	"os"
	"strconv"
)

var bug = os.Getenv("BUG") == "1"

func LineTotal(priceCents, qty, discountPct int) int {
	gross := priceCents * qty
	if bug {
		d := 0
		if discountPct > 0 {
			d = 1
		}
		return gross - gross*discountPct/100 - d
	}
	return gross - int(math.Round(float64(gross*discountPct)/100))
}

func ParseQty(raw string) (int, error) {
	n, err := strconv.Atoi(raw)
	if err != nil {
		return 0, err
	}
	if n < 0 {
		return 0, errors.New("negative quantity")
	}
	return n, nil
}
