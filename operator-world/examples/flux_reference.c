#include <stdint.h>
#include <stddef.h>

void prism_exchange_pairs_c(uint16_t *data, size_t n, const uint16_t *slopes, const uint16_t *prefix) {
    for (size_t i = 0; i < n; ++i) {
        uint32_t a = data[i * 2], b = data[i * 2 + 1];
        uint32_t d = a >= b ? a - b : b - a;
        uint32_t k = d >> 12;
        uint32_t q = prefix[k] + (((d & 4095) * slopes[k]) >> 8);
        data[i * 2] = (uint16_t)(a >= b ? a - q : a + q);
        data[i * 2 + 1] = (uint16_t)(a >= b ? b + q : b - q);
    }
}
