package cart

import (
	"fmt"
	"testing"
)

func TestLineTotal(t *testing.T) {
	cases := []struct{ p, q, d, want int }{{1000, 1, 10, 900}, {999, 3, 15, 2547}, {250, 4, 0, 1000}, {1999, 2, 5, 3798}}
	for _, c := range cases {
		t.Run(fmt.Sprintf("%d_x%d_off%d", c.p, c.q, c.d), func(t *testing.T) {
			if got := LineTotal(c.p, c.q, c.d); got != c.want {
				t.Errorf("LineTotal(%d, %d, %d) = %d, want %d", c.p, c.q, c.d, got, c.want)
			}
		})
	}
}

func TestParseQty(t *testing.T) {
	if n, err := ParseQty("3"); err != nil || n != 3 {
		t.Fatalf("ParseQty(\"3\") = %d, %v", n, err)
	}
}

func TestParseQtyGarbage(t *testing.T) {
	n, err := ParseQty("x")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	_ = n
}

func TestTax(t *testing.T) { t.Skip("tax service not mocked yet") }
