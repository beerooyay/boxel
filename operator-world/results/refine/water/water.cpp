// Prism water probe. C++20. Integer reference and causal adjoint agree exactly.
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <numeric>
#include <random>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
using I = int64_t;
using Clock = std::chrono::steady_clock;
constexpr int N = 64, cells = N * N, T = 16;
constexpr I scale = I(1) << (2 * T);
using Plane = std::array<I, cells>;
using Answers = std::array<I, T + 1>;
constexpr int dim = 1 + 2 * 13 * 13;
using Features = std::array<double, dim>;
using Prediction = std::array<double, dim>;
constexpr std::array<int, 4> dirs{-1, 1, -N, N};
void require(bool c, const char *label) {
    if (!c)
        throw std::runtime_error(label);
}
struct Layer {
    std::array<uint8_t, cells> high;
    std::array<uint8_t, cells / 2> packed;
    void pack(int i, int x) {
        require(x >= -2048 && x < 2048, "height overflow");
        high[i] = (x + 2048) >> 4;
        packed[i / 2] |= ((x + 2048) & 15) << (4 * (i & 1));
    }
    int coarse(int i) const { return 16 * int(high[i]) - 2048; }
    int low(int i) const { return (packed[i / 2] >> (4 * (i & 1))) & 15; }
    int height(int i) const { return coarse(i) + low(i); }
};
struct State {
    Layer h, v; // two successive free-surface displacement fields, h newer than v
    std::array<uint8_t, cells> open;
    int gauge, source;
    Answers inlet;
    I target;
};
State generate(int id) {
    State s{};
    std::mt19937_64 r(0x2b6f426550ULL + id);
    auto roll = [&](int span) { return int(r() % span); };
    int x = 18 + roll(N - 36), y = 18 + roll(N - 36);
    s.gauge = x + N * y;
    int dx = roll(5) - 2, dy = roll(5) - 2;
    s.source = s.gauge + dx + dy * N;
    int strength = 180 + roll(520);
    for (int t = 1; t <= T; t++)
        s.inlet[t] = (strength * (80 + roll(41))) / 100;
    // Independent continuous-valued target relative to the known inlet setting.
    s.target = (I(20000 + roll(1380001)) * strength) * scale / 1000000;
    for (int i = 0; i < cells; i++) {
        int m = 15;
        if (i % N == 0)
            m ^= 1;
        if (i % N == N - 1)
            m ^= 2;
        if (i < N)
            m ^= 4;
        if (i >= cells - N)
            m ^= 8;
        s.open[i] = m;
    }
    for (int wall = 0; wall < 4; wall++) {
        int u = x + roll(15) - 7, w = y + roll(15) - 7;
        int dir = roll(2) ? 1 : 3, length = 3 + roll(10);
        for (int k = 0; k < length; k++) {
            int i = w * N + u + (k - length / 2) * (dir == 1 ? N : 1);
            s.open[i] &= ~(1 << dir);
            s.open[i + dirs[dir]] &= ~(1 << (dir ^ 1));
        }
    }
    // Superpose incident traveling waves with discrete-grid dispersion.
    struct Wave {
        double kx, ky, phase, omega, amp;
    };
    std::array<Wave, 6> waves;
    for (auto &a : waves) {
        double theta = roll(62831) / 10000.;
        double freq = .18 + roll(950) / 1000.;
        a.kx = std::cos(theta) * freq;
        a.ky = std::sin(theta) * freq;
        a.phase = roll(62831) / 10000.;
        a.omega = std::acos(.5 + .25 * (std::cos(a.kx) + std::cos(a.ky)));
        a.amp = 22 + roll(81);
    }
    for (int i = 0; i < cells; i++) {
        double h = 0, v = 0;
        for (auto a : waves) {
            double phase = a.kx * (i % N) + a.ky * (i / N) + a.phase;
            h += a.amp * std::sin(phase);
            v += a.amp * std::sin(phase + a.omega);
        }
        s.h.pack(i, int(std::round(h)));
        s.v.pack(i, int(std::round(v)));
    }
    return s;
}
// Independent all-cell solver, written in terms of velocity, edge flux and forcing.
// On step k, integers represent heights scaled by 4^k. Before step 1 both
// original frames have unit scale. No intermediate floors or floating point.
I dense(const State &s, int delay) {
    Plane a, b, c;
    I *old = a.data(), *now = b.data(), *next = c.data();
    for (int i = 0; i < cells; i++) {
        now[i] = s.h.height(i);
        old[i] = s.v.height(i);
    }
    for (int t = 1; t <= T; t++) {
        for (int i = 0; i < cells; i++) {
            int mask = s.open[i];
            I h = now[i], flux = 0;
            if (mask & 1)
                flux += now[i - 1] - h;
            if (mask & 2)
                flux += now[i + 1] - h;
            if (mask & 4)
                flux += now[i - N] - h;
            if (mask & 8)
                flux += now[i + N] - h;
            next[i] = 4 * h + 3 * (h - (t == 1 ? 1 : 4) * old[i]) + flux;
        }
        if (t <= delay) {
            next[s.source] += s.inlet[t] << (2 * t);
            // Small spray over the 5x5 footprint surrounding the inlet.
            I spray = (s.inlet[t] / 32) << (2 * t);
            for (int v = -2; v <= 2; v++)
                for (int u = -2; u <= 2; u++)
                    next[s.source + v * N + u] += spray;
        }
        std::swap(old, now);
        std::swap(now, next);
    }
    return now[s.gauge];
}
Answers ground(const State &s) {
    Answers a;
    for (int d = 0; d <= T; d++)
        a[d] = dense(s, d);
    return a;
}
int best(const Answers &shift, I residual) {
    int d = 0;
    for (int i = 1; i <= T; i++)
        if (std::abs(shift[i] - residual) <= std::abs(shift[d] - residual))
            d = i;
    return d;
}
template <class F> inline void diamond(int center, int r, F f) {
    for (int y = -r; y <= r; y++) {
        int w = r - std::abs(y);
        int p = center + y * N;
        for (int i = p - w; i <= p + w; i++)
            f(i);
    }
}
struct Kernel {
    Plane cur, prev;
    Answers shift;
};
// Construct all 17 offsets by running a unit pulse backward through the
// actual barrier network. No fitted coefficients or scene cache here.
void adjoint(const State &s, Kernel &k) {
    int p = s.gauge;
    // Neighbor reads by the outer shell must also see zero.
    diamond(p, T + 1, [&](int i) { k.cur[i] = k.prev[i] = 0; });
    k.cur[p] = 1;
    I *f = k.cur.data(), *g = k.prev.data();
    for (int r = 1; r <= T; r++) {
        int j = T + 1 - r;
        I area = 0;
        for (int y = -2; y <= 2; y++) {
            int q = s.source + y * N;
            area += f[q - 2] + f[q - 1] + f[q] + f[q + 1] + f[q + 2];
        }
        k.shift[j] = (s.inlet[j] << (2 * j)) * f[s.source] + ((s.inlet[j] / 32) << (2 * j)) * area;
        diamond(p, r, [&](int i) {
            int mask = s.open[i];
            I sum = (7 - __builtin_popcount(mask)) * f[i] - 12 * g[i];
            for (int l = 0; l < 4; l++)
                if ((mask >> l) & 1)
                    sum += f[i + dirs[l]];
            g[i] = sum;
        });
        std::swap(f, g);
    }
    static_assert(T % 2 == 0); // f holds G16 after even steps, g holds G15.
    k.shift[0] = 0;
    for (int i = 1; i <= T; i++)
        k.shift[i] += k.shift[i - 1];
}
Features describe(const State &s) {
    Features x{};
    x[0] = 1;
    int j = 1;
    for (int y = -6; y <= 6; y++)
        for (int b = -6; b <= 6; b++) {
            int i = s.gauge + y * N + b;
            x[j++] = (s.h.coarse(i) + 7.5) / 128.;
            x[j++] = (s.h.coarse(i) - s.v.coarse(i)) / 32.;
        }
    return x;
}
I predict(const State &s, const Prediction &weights) {
    auto x = describe(s);
    return I(std::llround(
        std::clamp(std::inner_product(x.begin(), x.end(), weights.begin(), 0.), -8192., 8192.) *
        scale));
}
struct Answer {
    int pick, stage;
    I lo, hi;
    int observed, lows;
    Answers shifts;
};
// mode 0 exact local, 1 raw model, 2 progressive high-bit proof,
// 3 regression proposal verified or corrected by the same progressive rule.
__attribute__((noinline)) Answer solve(const State &s, const Prediction &weights, int mode) {
    Kernel k;
    adjoint(s, k);
    int proposal = -1;
    if (mode == 1 || mode == 3) {
        I base = predict(s, weights);
        proposal = best(k.shift, s.target - base);
        if (mode == 1)
            return {proposal, -1, base, base, 0, 0, k.shift};
    }
    I lo = 0, hi = 0;
    int count = 0, low = 0;
    auto visit = [&](const Layer &layer, I c, int i) {
        if (!c)
            return;
        ++count;
        if (!mode) {
            lo += c * layer.height(i);
            return;
        }
        I a = c * layer.coarse(i);
        lo += a + std::min<I>(0, c * 15);
        hi += a + std::max<I>(0, c * 15);
    };
    diamond(s.gauge, T, [&](int i) {
        visit(s.h, k.cur[i], i);
        visit(s.v, -3 * k.prev[i], i);
    });
    if (!mode)
        return {best(k.shift, s.target - lo), 3, lo, lo, count, count, k.shift};
    auto refine = [&](const Layer &layer, I c, int i) {
        if (!c)
            return;
        ++low;
        I a = c * layer.low(i);
        lo += a - std::min<I>(0, c * 15);
        hi += a - std::max<I>(0, c * 15);
    };
    auto take = [&](int i) {
        refine(s.h, k.cur[i], i);
        refine(s.v, -3 * k.prev[i], i);
    };
    constexpr int R = 9, S = 11;
    auto annulus = [&](int inner, int outer) {
        int p = s.gauge;
        for (int y = -outer; y <= outer; y++) {
            int i = p + y * N;
            for (int u = std::max(1, inner + 1 - std::abs(y)); u <= outer - std::abs(y); u++) {
                take(i - u);
                take(i + u);
            }
            if (std::abs(y) > inner)
                take(i);
        }
    };
    // The learned path only accepts a proposal if every rival loses on
    // both interval endpoints. If the proposal fails, refine the input.
    if (mode == 3) {
        bool ok = true;
        for (int i = 0; i <= T; i++)
            if (i != proposal) {
                I a = k.shift[i], b = k.shift[proposal];
                I end = s.target - (a > b ? lo : hi);
                I gap = std::abs(a - end) - std::abs(b - end);
                if (gap < 0 || (gap == 0 && i > proposal)) {
                    ok = false;
                    break;
                }
            }
        if (ok)
            return {proposal, 0, lo, hi, count, low, k.shift};
        diamond(s.gauge, R, take);
    }
    for (int j = mode == 3 ? 1 : 0; j < 3; j++) {
        int left = best(k.shift, s.target - lo), right = best(k.shift, s.target - hi);
        if (left == right)
            return {left, j, lo, hi, count, low, k.shift};
        if (j == 0)
            diamond(s.gauge, R, take);
        else if (j == 1)
            annulus(R, S);
        else
            annulus(S, T);
    }
    require(hi == lo, "incomplete refinement");
    return {best(k.shift, s.target - lo), 3, lo, hi, count, low, k.shift};
}
void training() {
    for (int id = 0; id < 2048; id++) {
        State s = generate(id);
        Features x = describe(s);
        double y = double(dense(s, 0)) / scale;
        std::cout.write((const char *)x.data(), sizeof(x));
        std::cout.write((const char *)&y, sizeof(y));
    }
}
void self_test(const Prediction &model) {
    int cases = 0, ties = 0, full = 0;
    for (int z = 0; z < 12; z++) {
        State s = generate(3010 + z);
        if (z == 0)
            s.inlet.fill(0);
        if (z == 1)
            s.open.fill(0);
        if (z >= 2 && z < 6) {
            s.h = {};
            s.v = {};
            for (int i = 0; i < cells; i++) {
                bool positive = (z < 4 ? z % 2 : (i % 2 == z % 2));
                s.h.pack(i, positive ? 2047 : -2048);
                s.v.pack(i, positive ? -2048 : 2047);
            }
        }
        auto exact = ground(s), sorted = exact;
        std::sort(sorted.begin(), sorted.end());
        // Test each pairwise boundary and a one-numerator displacement either way.
        for (int j = 1; j <= T; j++)
            for (int delta = -1; delta <= 1; delta++) {
                s.target = (sorted[j] + sorted[j - 1]) / 2 + delta;
                int oracle = best(exact, s.target);
                for (int mode : {0, 2, 3}) {
                    auto q = solve(s, model, mode);
                    require(q.pick == oracle, "midpoint failure");
                    for (int d = 0; d <= T; d++) {
                        require(q.lo + q.shifts[d] <= exact[d] && exact[d] <= q.hi + q.shifts[d],
                                "bound failure");
                        if (mode == 0)
                            require(q.lo + q.shifts[d] == exact[d], "exact failure");
                    }
                    if (mode == 3 && q.stage == 3)
                        ++full;
                }
                ++cases;
                if (delta == 0)
                    ++ties;
            }
    }
    std::cout << cases << " stress queries, " << ties << " midpoints, " << full
              << " full hybrid refinements. All passed.\n";
}
void benchmark(const Prediction &model, int first, int scenes, int repeats,
               const std::string &path) {
    require(repeats > 0 && repeats % 4 == 0, "use a multiple of 4 trials");
    const char *methods[] = {"fixed", "ridge", "shave", "hybrid"};
    std::ofstream trace(path + "/trials.csv"), choices(path + "/decisions.csv");
    trace << "sid,rep,position,method,ns\n";
    choices << "sid,target_q,oracle,dense_ns";
    for (int d = 0; d <= T; d++)
        choices << ",height" << d;
    for (auto name : methods)
        for (auto col : {"pick", "stage", "count", "lows", "lo", "hi"})
            choices << ',' << name << '_' << col;
    choices << '\n';
    for (int sid = first; sid < first + scenes; sid++) {
        auto s = generate(sid);
        auto start = Clock::now();
        auto a = ground(s);
        int oracle = best(a, s.target);
        auto duration =
            std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - start).count();
        choices << sid << ',' << s.target << ',' << oracle << ',' << duration;
        for (auto h : a)
            choices << ',' << h;
        Answer warm[4];
        for (int j = 0; j < 4; j++) {
            auto q = solve(s, model, j);
            warm[j] = q;
            choices << ',' << q.pick << ',' << q.stage << ',' << q.observed << ',' << q.lows << ','
                    << q.lo << ',' << q.hi;
        }
        choices << '\n';
        for (int rep = 0; rep < repeats; rep++)
            for (int pos = 0; pos < 4; pos++) {
                int m = (sid + rep + pos) % 4;
                start = Clock::now();
                auto b = solve(s, model, m);
                auto ns = std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - start)
                              .count();
                require(b.pick == warm[m].pick && b.lo == warm[m].lo && b.hi == warm[m].hi,
                        "non-repeatable");
                for (int d = 0; d <= T; d++) {
                    require(a[d] - a[0] == b.shifts[d], "shift mismatch");
                    if (m != 1)
                        require(b.lo + b.shifts[d] <= a[d] && b.hi + b.shifts[d] >= a[d],
                                "out of bounds");
                }
                if (m != 1)
                    require(b.pick == oracle, "uncertified answer");
                trace << sid << ',' << rep << ',' << pos << ',' << methods[m] << ',' << ns << '\n';
            }
    }
    trace.close();
    choices.close();
    require(trace.good() && choices.good(), "bad output path");
}
} // namespace

int main(int argc, char **argv) {
    if (argc == 2 && std::string(argv[1]) == "train")
        training();
    else if (argc == 6 || (argc == 3 && std::string(argv[2]) == "check")) {
        std::ifstream input(argv[1], std::ios::binary);
        Prediction model;
        input.read((char *)model.data(), sizeof(model));
        require(input.good() && input.peek() == EOF, "model missing");
        for (double w : model)
            require(std::isfinite(w), "invalid weights");
        if (argc == 3)
            self_test(model);
        else
            benchmark(model, std::stoi(argv[2]), std::stoi(argv[3]), std::stoi(argv[4]), argv[5]);
    } else
        throw std::runtime_error("water train OR water weights.f64 check OR water weights.f64 "
                                 "first count repeats folder");
}
