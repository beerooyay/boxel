// Serial reversible ZFP on four independent 8x8x8 channels in one stream.
// Since the z extents are multiples of 4, no 4x4x4 transform crosses channels.
#include <assert.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <zfp.h>

enum { N = 2048, BLOCK = 64 };
typedef struct {
  int32_t lanes[N];
  zfp_field *field;
  zfp_stream *codec;
  bitstream *stream;
  void *buffer;
  size_t capacity;
} workspace;

workspace *prism_start(void) {
  workspace *w = calloc(1, sizeof(*w));
  assert(w);
  w->field = zfp_field_3d(w->lanes, zfp_type_int32, 8, 8, 32);
  w->codec = zfp_stream_open(NULL);
  assert(w->field && w->codec);
  zfp_stream_set_reversible(w->codec);
  w->capacity = zfp_stream_maximum_size(w->codec, w->field);
  w->buffer = calloc(1, w->capacity);
  assert(w->buffer);
  w->stream = stream_open(w->buffer, w->capacity);
  assert(w->stream);
  zfp_stream_set_bit_stream(w->codec, w->stream);
  return w;
}

void prism_stop(workspace *w) {
  zfp_field_free(w->field);
  zfp_stream_close(w->codec);
  stream_close(w->stream);
  free(w->buffer);
  free(w);
}

size_t prism_encode(workspace *w, const uint16_t *in, int zero_preserving,
                    void *dst, size_t limit) {
  for (int c = 0; c < 4; ++c) {
    for (int j = 0; j < 512; j += BLOCK) {
      int32_t *lane = w->lanes + 512*c + j;
      uint16_t tmp[BLOCK];
      for (int k = 0; k < BLOCK; ++k) tmp[k] = in[4*(j+k)+c];
      if (zero_preserving)
        for (int k = 0; k < BLOCK; ++k) lane[k] = (int16_t)tmp[k] * 32768;
      else
        zfp_promote_uint16_to_int32(lane, tmp, 3);
    }
  }
  zfp_stream_rewind(w->codec);
  size_t len = zfp_compress(w->codec, w->field);
  assert(len && len <= limit && len <= w->capacity);
  memcpy(dst, w->buffer, len);
  return len;
}

void prism_decode(workspace *w, const void *src, size_t len,
                  int zero_preserving, uint16_t *out) {
  assert(len && len <= w->capacity);
  memcpy(w->buffer, src, len);
  zfp_stream_rewind(w->codec);
  size_t nread = zfp_decompress(w->codec, w->field);
  assert(nread == len);
  for (int c = 0; c < 4; ++c) {
    for (int j = 0; j < 512; j += BLOCK) {
      const int32_t *lane = w->lanes + 512*c + j;
      uint16_t tmp[BLOCK];
      if (zero_preserving)
        for (int k = 0; k < BLOCK; ++k) tmp[k] = (uint16_t)(lane[k] >> 15);
      else
        zfp_demote_int32_to_uint16(tmp, lane, 3);
      for (int k = 0; k < BLOCK; ++k) out[4*(j+k)+c] = tmp[k];
    }
  }
}
