// Read-only resident point queries on Prism's exact atlas and NanoVDB.
// The input is local little-endian data generated and checked by nano_export.py.
#include <nanovdb/tools/CreateNanoGrid.h>
#include <zstd.h>
#include <algorithm>
#include <array>
#include <bit>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <random>
#include <stdexcept>
#include <vector>

namespace fs = std::filesystem;
using Word = uint64_t; // Pack the four unsigned 16-bit channels.
using Coord = nanovdb::Coord;
constexpr uint32_t Empty = UINT32_MAX;
static_assert(std::endian::native == std::endian::little);
void check(bool ok, const char *msg) {
    if (!ok) throw std::runtime_error(msg);
}
template<class T>
T load(const uint8_t *src) {
    T word;
    std::memcpy(&word, src, sizeof(word));
    return word;
}
template<class T>
std::vector<T> read_file(fs::path file) {
    std::ifstream in(file, std::ios::binary);
    const size_t bytes = fs::file_size(file);
    check(bytes % sizeof(T) == 0, "bad array length");
    std::vector<T> out(bytes / sizeof(T));
    in.read(reinterpret_cast<char *>(out.data()), bytes);
    check(in.good(), "cannot read fixture");
    return out;
}

// Byte-compatible host reader of the Rust-produced GPU compact payload.
// The padded last word permits one unaligned load for up to 16 bits at any shift.
inline Word read_record(const uint8_t *rec, unsigned voxel) {
    if (!rec[0]) return load<Word>(rec + 8 + 8 * voxel);
    const uint8_t *index = rec + 8 + 8 * (voxel >> 6);
    const uint8_t *slices = rec + 72;
    unsigned lane = voxel & 63;
    Word result = 0;
    for (unsigned c = 0; c < 4; ++c) {
        auto p = slices + load<uint16_t>(index + 2 * c);
        const unsigned tag = *p++, bits = tag & 31;
        unsigned value = 0, rank = lane;
        if (tag & 32) {
            value = load<uint16_t>(p);
            p += 2;
        }
        if (tag & 64) {
            Word active = load<Word>(p), bit = Word(1) << lane;
            if (!(bit & active)) continue;
            rank = std::popcount(active & (bit - 1));
            p += 8;
        }
        if (bits) {
            const unsigned start = rank * bits;
            value += (load<uint32_t>(p + (start >> 3)) >> (start & 7)) & ((1u << bits) - 1);
        }
        result |= Word(value) << (16 * c);
    }
    return result;
}

struct Atlas {
    int nx, ny, nz; // Dimensions in bricks, zero-based.
    std::vector<Word> raw;
    std::vector<uint32_t> pages, cindex;
    std::vector<uint8_t> records;
    explicit Atlas(const std::vector<fs::path> &paths) {
        const int tiles = int(std::sqrt(paths.size()));
        check(size_t(tiles * tiles) == paths.size(), "expected square tile count");
        for (int t = 0; t < int(paths.size()); ++t) {
            fs::path file = paths[t];
            auto p = read_file<uint32_t>(file.replace_extension("pages"));
            auto c = read_file<uint32_t>(file.replace_extension("cindex"));
            auto r = read_file<uint8_t>(file.replace_extension("records"));
            auto b = read_file<Word>(file.replace_extension("bin"));
            size_t raw_directory = 0, compact_bytes = 0;
            char comma;
            std::ifstream(file.replace_extension("meta")) >> raw_directory >> comma >> compact_bytes;
            check(p.size() == c.size() && raw_directory == 4*p.size() && b.size() % 512 == 0 &&
                  compact_bytes == 4*c.size() + r.size() + 4*(b.size()/512), "atlas size mismatch");
            int n = int(std::round(std::cbrt(p.size())));
            if (!t) {
                nx = ny = n * tiles;
                nz = n;
                pages.resize(nx * ny * nz, Empty);
                cindex.resize(pages.size(), Empty);
            }
            check(n == nz && n*n*n == int(p.size()), "bad shape");
            for (int i = 0; i < n*n*n; ++i) {
                int x = (t % tiles)*n + i%n, y = (t / tiles)*n + i/n%n, z = i/n/n;
                int j = (z*ny + y)*nx + x;
                check((p[i] == Empty) == (c[i] == Empty), "page mismatch");
                if (p[i] != Empty) {
                    check(p[i] < b.size()/512 && c[i] < r.size(), "broken page");
                    pages[j] = p[i] + uint32_t(raw.size()/512);
                    cindex[j] = c[i] + uint32_t(records.size());
                }
            }
            raw.insert(raw.end(), b.begin(), b.end());
            records.insert(records.end(), r.begin(), r.end());
        }
        records.resize(records.size() + 4); // sentinel for read_record, charged separately
    }
    size_t native_size() const { return pages.size()*4 + raw.size()*8; }
    size_t prism_size() const { return cindex.size()*4 + records.size()-4 + (raw.size()/512)*4; }
    int page(const Coord &q) const { return ((q[2]/8)*ny + q[1]/8)*nx + q[0]/8; }
    static int cell(const Coord &q) { return (q[2]&7)*64 + (q[1]&7)*8 + (q[0]&7); }
    Word native(const Coord &q) const {
        uint32_t slot = pages[page(q)];
        return slot == Empty ? 0 : raw[slot*512 + cell(q)];
    }
    Word prism(const Coord &q) const {
        uint32_t offset = cindex[page(q)];
        return offset == Empty ? 0 : read_record(records.data() + offset, cell(q));
    }
    template<class F> void each(F visit) const {
        for (int z=0; z<8*nz; ++z)
            for (int y=0; y<8*ny; ++y)
                for (int x=0; x<8*nx; ++x) {
                    Coord q(x, y, z);
                    visit(q, native(q));
                }
    }
};

// Matched topology control. A flat 4-byte page table instead of a VDB tree,
// then an occupancy mask and one u32 sidecar offset for each 64-voxel slice.
// Arrays are separate so no padding is required between 8+4 byte entries.
struct FlatMask {
    std::vector<Word> masks, sidecar;
    std::vector<uint32_t> starts;
    explicit FlatMask(const Atlas &a) {
        for (size_t k=0; k<a.raw.size(); k+=64) {
            starts.push_back(uint32_t(sidecar.size()));
            Word mask = 0;
            for (int j=0; j<64; ++j) {
                if (a.raw[k+j]) {
                    mask |= Word(1) << j;
                    sidecar.push_back(a.raw[k+j]);
                }
            }
            masks.push_back(mask);
        }
    }
    size_t bytes(const Atlas &a) const {
        return 4*a.pages.size() + 12*masks.size() + 8*sidecar.size();
    }
    Word lookup(const Atlas &a, const Coord &q) const {
        uint32_t k = a.pages[a.page(q)];
        if (k == Empty) return 0;
        unsigned cell = a.cell(q), j = 8*k + cell/64;
        Word bit = Word(1) << (cell & 63), mask = masks[j];
        if ((bit & mask) == 0) return 0;
        return sidecar[starts[j] + std::popcount(mask & (bit - 1))];
    }
};

struct ZstdBlocks {
    ZSTD_DCtx *context = ZSTD_createDCtx();
    std::vector<uint32_t> offsets{0};
    std::vector<uint8_t> bytes;

    explicit ZstdBlocks(const Atlas &atlas) {
        check(context, "cannot allocate Zstd context");
        ZSTD_CCtx *encoder = ZSTD_createCCtx();
        check(encoder, "cannot allocate Zstd encoder");
        std::vector<uint8_t> buf(ZSTD_compressBound(4096));
        for (size_t start=0; start<atlas.raw.size(); start+=512) {
            const auto p = reinterpret_cast<const uint8_t *>(atlas.raw.data() + start);
            auto n = ZSTD_compressCCtx(encoder, buf.data(), buf.size(), p, 4096, 1);
            check(!ZSTD_isError(n), "Zstd compression failed");
            if (n < 4096) bytes.insert(bytes.end(), buf.data(), buf.data() + n);
            else bytes.insert(bytes.end(), p, p + 4096);
            offsets.push_back(uint32_t(bytes.size()));
        }
        ZSTD_freeCCtx(encoder);
    }
    ~ZstdBlocks() { ZSTD_freeDCtx(context); }
    template<size_t N> struct Cache {
        // One most-recent brick or an N-way fully associative LRU cache.
        // Keep the backing directory outside the timing loop.
        std::vector<uint32_t> directory;
        uint32_t keys[N], prev[N], next[N], first=0, last=N-1;
        Word bricks[N][512];
        size_t misses = 0;
        size_t bytes() const { return sizeof(*this) + directory.size()*4; }
        explicit Cache(size_t count) {
            if constexpr(N > 1) directory.resize(count, Empty);
            for (unsigned i=0; i<N; ++i) {
                keys[i] = Empty;
                prev[i] = i-1;
                next[i] = i+1;
            }
            next[last] = Empty;
        }
        Word lookup(ZstdBlocks &src, const Atlas &atlas, const Coord &q) {
            uint32_t slot = atlas.pages[atlas.page(q)];
            if (slot == Empty) return 0;
            uint32_t line = 0;
            if constexpr (N > 1) {
                line = directory[slot];
                if (line == Empty) {
                    line = last;
                    if (keys[line] != Empty) directory[keys[line]] = Empty;
                    directory[slot] = line;
                }
                if (line != first) {
                    next[prev[line]] = next[line];
                    if (last == line) last = prev[line];
                    else prev[next[line]] = prev[line];
                    prev[first] = line;
                    next[line] = first;
                    first = line;
                }
            }
            if (keys[line] != slot) {
                ++misses;
                auto begin = src.offsets[slot], len = src.offsets[slot+1] - begin;
                const auto p = src.bytes.data() + begin;
                if (len == 4096) std::memcpy(bricks[line], p, 4096);
                else check(ZSTD_decompressDCtx(src.context, bricks[line], 4096, p, len) == 4096,
                           "Zstd decompression failed");
                keys[line] = slot;
            }
            return bricks[line][atlas.cell(q)];
        }
    };
};

using Clock = std::chrono::steady_clock;
template<class F>
double bench(const std::vector<Coord> &points, Word expected, F lookup) {
    Word sum = 0;
    auto start = Clock::now();
    for (const auto &q : points) sum += lookup(q);
    auto stop = Clock::now();
    check(sum == expected, "query checksum mismatch");
    return std::chrono::duration<double, std::nano>(stop - start).count()/points.size();
}

void evaluate(const std::string &name, const std::vector<fs::path> &inputs) {
    Atlas a(inputs);
    using Source = nanovdb::tools::build::Grid<float>;
    Source topology(0.0f);
    auto build = topology.getAccessor();
    std::vector<Coord> active;
    a.each([&](const Coord &q, Word v) {
        if (!v) return;
        build.setValue(q, 1.0f);
        active.push_back(q);
    });
    auto handle = nanovdb::tools::createNanoGrid<Source, nanovdb::ValueOnIndex>(topology, 0u, false, false);
    const auto *grid = handle.grid<nanovdb::ValueOnIndex>();
    check(grid && grid->valueCount() == 1 + active.size(), "unexpected NanoVDB value count");
    auto access = grid->getAccessor();
    std::vector<Word> sidecar(grid->valueCount(), 0);
    for (auto q : active) {
        auto idx = access.getValue(q);
        check(idx && idx < sidecar.size() && !sidecar[idx], "bad sidecar index");
        sidecar[idx] = a.native(q);
    }
    ZstdBlocks zs(a);
    FlatMask flat(a);
    auto mask = [&](const Coord &q) { return flat.lookup(a, q); };
    ZstdBlocks::Cache<1> z1(a.raw.size()/512);
    ZstdBlocks::Cache<64> z64(a.raw.size()/512);
    auto nano = [&](const Coord &q) { return sidecar[access.getValue(q)]; };
    auto prism = [&](const Coord &q) { return a.prism(q); };
    auto native = [&](const Coord &q) { return a.native(q); };
    auto zstd1 = [&](const Coord &q) { return z1.lookup(zs, a, q); };
    auto zstd64 = [&](const Coord &q) { return z64.lookup(zs, a, q); };
    // Every voxel of the full window, not a sample of occupied slots.
    a.each([&](const Coord &q, Word v) {
        check(mask(q) == v && nano(q) == v && prism(q) == v && zstd1(q) == v && zstd64(q) == v, "value mismatch");
    });

    std::mt19937 rng(71939);
    constexpr size_t Queries = 16384, Methods = 6, Rounds = 12;
    for (auto mode : {"uniform", "active", "rows"}) {
        std::vector<Coord> points;
        auto pick = [&](int n) { return std::uniform_int_distribution<int>(0, n-1)(rng); };
        while (points.size() < Queries) {
            if (mode[0] == 'a') points.push_back(active[pick(int(active.size()))]);
            else if (mode[0] == 'u') points.push_back(Coord{pick(8*a.nx), pick(8*a.ny), pick(8*a.nz)});
            else {
                auto y = pick(8*a.ny), z = pick(8*a.nz);
                for (int x=0; x<8*a.nx && points.size()<Queries; ++x) points.emplace_back(x, y, z);
            }
        }
        Word expected = 0;
        unsigned resident = 0;
        for (auto q : points) {
            expected += native(q);
            resident += a.pages[a.page(q)] != Empty;
        }
        std::array<std::vector<double>, Methods> timings;
        for (size_t round=0; round<=Rounds; ++round) {
            auto misses1 = z1.misses, misses64 = z64.misses;
            for (size_t i=0; i<Methods; ++i) {
                size_t k = (i + round) % Methods;
                double ns = 0;
                switch (k) {
                    case 0: ns = bench(points, expected, native); break;
                    case 1: ns = bench(points, expected, prism); break;
                    case 2: ns = bench(points, expected, nano); break;
                    case 3: ns = bench(points, expected, zstd1); break;
                    case 4: ns = bench(points, expected, zstd64); break;
                    case 5: ns = bench(points, expected, mask); break;
                }
                if (round) timings[k].push_back(ns);
            }
            if (round) {
                std::cerr << name << ',' << mode << ',' << round << ',' << resident
                          << ',' << z1.misses-misses1 << ',' << z64.misses-misses64;
                for (auto &t : timings) std::cerr << ',' << t.back();
                std::cerr << '\n';
            }
        }
        size_t side_bytes = sidecar.size()*sizeof(Word);
        std::cout << name << ',' << mode << ',' << a.pages.size()*512 << ',' << active.size()
                  << ',' << a.raw.size()/512 << ',' << a.native_size() << ',' << a.prism_size()
                  << ',' << handle.bufferSize() << ',' << side_bytes << ',' << handle.bufferSize() + side_bytes
                  << ',' << zs.bytes.size()+4*(a.pages.size()+zs.offsets.size())
                  << ',' << ZSTD_sizeof_DCtx(zs.context) << ',' << z1.bytes() << ',' << z64.bytes() << ',' << flat.bytes(a)
                  << ',' << Queries << ',' << Rounds << ',' << expected;
        for (auto &t : timings) {
            std::sort(t.begin(), t.end());
            std::cout << ',' << (t[Rounds/2-1]+t[Rounds/2])*0.5;
        }
        std::cout << std::endl;
    }
}

int main(int argc, char **argv) {
    check(argc == 2, "usage: nano_compare reexported-snapshots");
    std::vector<fs::path> synth, manta;
    for (const auto &entry : fs::directory_iterator(argv[1])) {
        fs::path path = entry.path();
        if (path.extension() != ".bin") continue;
        (path.stem().string().starts_with("mantaflow") ? manta : synth).push_back(path);
    }
    check(synth.size() == 25 && manta.size() == 4, "wrong fixture count");
    std::cerr << std::fixed << std::setprecision(3)
              << "snapshot,trace,round,resident_queries,zstd1_misses,zstd64_misses,native_ns,prism_ns,"
                 "nano_ns,zstd1_cache_ns,zstd64_cache_ns,flat_mask_ns\n";
    std::cout << std::fixed << std::setprecision(3)
              << "snapshot,trace,voxels,active_voxels,bricks,native_B,prism_B,nano_grid_B,nano_sidecar_B,nano_B,"
                 "zstd_B,zstd_context_B,zstd1_cache_B,zstd64_cache_B,flat_mask_B,queries,repetitions,checksum,"
                 "native_ns,prism_ns,nano_ns,zstd1_cache_ns,zstd64_cache_ns,flat_mask_ns\n";
    for (auto *group : {&synth, &manta}) {
        std::sort(group->begin(), group->end());
        for (const auto &path : *group) evaluate(path.stem().string(), {path});
        evaluate(group == &synth ? "tiled-synthetic" : "tiled-mantaflow", *group);
    }
}
