"""지난 N일 Claude Code 세션 기록에서 모델별 토큰 사용량 기준선을 뽑는다(읽기 전용).
usage: baseline_usage.py <projects_dir> <project_prefix> <days> <now_iso> [out_json]
- 메인: <proj>/<session>.jsonl, 서브에이전트: <proj>/<session>/subagents/agent-*.jsonl
- 같은 응답이 여러 줄로 기록되므로 message.id 로 중복을 없앤다.
- 비용은 Claude API 정가로 환산한 참고치다(구독 한도 소모량과 같지 않다).
"""
import collections
import datetime
import glob
import json
import os
import statistics
import sys

root, prefix, days, now_iso = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
out_json = sys.argv[5] if len(sys.argv) > 5 else None
now = datetime.datetime.fromisoformat(now_iso)
since = now - datetime.timedelta(days=days)
KST = datetime.timezone(datetime.timedelta(hours=9))
# 100만 토큰당 달러: (입력, 출력, 캐시 읽기, 캐시 쓰기 5분, 캐시 쓰기 1시간)
PRICE = {
    "claude-fable-5-2": (8, 40, 0.20, 10, 16), "claude-fable-5-1": (10, 50, 0.25, 12.5, 20),
    "claude-opus-5-6": (4, 20, 0.20, 5, 8), "claude-sonnet-5-6": (2, 10, 0.10, 2.5, 4),
    "claude-opus-5-5": (4, 20, 0.20, 5, 8), "claude-sonnet-5-5": (2, 10, 0.10, 2.5, 4),
    "claude-haiku-5-5": (0.10, 0.50, 0.01, 0.125, 0.20),
}


# 표에 없는 모델(Opus 4.x, Sonnet 5 등)은 엔진이 받아 둔 단가(~/.claude.json 의 additionalModelCostsCache)로 채운다.
try:
    _cache = json.load(open(os.path.expanduser("~/.claude.json"), encoding="utf-8")).get("additionalModelCostsCache") or {}
except Exception:
    _cache = {}
for _k, _c in _cache.items():
    try:
        PRICE.setdefault(_k, (_c["inputTokens"], _c["outputTokens"], _c["promptCacheReadTokens"], _c["promptCacheWriteTokens"], _c["promptCacheWrite1hTokens"]))
    except Exception:
        pass


def price_of(model):
    # 가장 긴 접두사를 고른다("claude-opus-5" 가 "claude-opus-5-5" 를 가로채지 않게).
    best = None
    for k in PRICE:
        if model and model.startswith(k) and (best is None or len(k) > len(best)):
            best = k
    return PRICE[best] if best else None


seen = set()
agg = collections.defaultdict(lambda: collections.Counter())
ctx = collections.defaultdict(list)
per_day = collections.defaultdict(lambda: collections.Counter())
sessions = collections.defaultdict(set)
effort_seen = collections.Counter()
files = 0
for proj in sorted(glob.glob(os.path.join(root, prefix + "*"))):
    mains = glob.glob(os.path.join(proj, "*.jsonl"))
    subs = glob.glob(os.path.join(proj, "*", "subagents", "agent-*.jsonl"))
    for path, kind in [(p, "main") for p in mains] + [(p, "sub") for p in subs]:
        if datetime.datetime.fromtimestamp(os.path.getmtime(path), datetime.timezone.utc) < since:
            continue
        files += 1
        sid = os.path.basename(path)[:8] if kind == "main" else path.split(os.sep)[-3][:8]
        for line in open(path, encoding="utf-8", errors="replace"):
            if '"usage"' not in line:
                continue
            try:
                r = json.loads(line)
            except Exception:
                continue
            m = r.get("message")
            if not isinstance(m, dict) or not isinstance(m.get("usage"), dict):
                continue
            ts = r.get("timestamp")
            try:
                t = datetime.datetime.fromisoformat(ts.replace("Z", "+00:00"))
            except Exception:
                continue
            if t < since:
                continue
            mid = m.get("id") or r.get("uuid")
            if mid in seen:
                continue
            seen.add(mid)
            for k in ("effort", "effortLevel"):
                if r.get(k):
                    effort_seen[str(r.get(k))] += 1
            u = m["usage"]
            model = m.get("model") or "?"
            if model == "<synthetic>":
                continue
            cc = u.get("cache_creation") or {}
            w5, w1 = cc.get("ephemeral_5m_input_tokens", 0) or 0, cc.get("ephemeral_1h_input_tokens", 0) or 0
            wt = u.get("cache_creation_input_tokens", 0) or 0
            if not (w5 or w1):
                w5 = wt
            i, o, cr = u.get("input_tokens", 0) or 0, u.get("output_tokens", 0) or 0, u.get("cache_read_input_tokens", 0) or 0
            key = (model, kind)
            a = agg[key]
            a["n"] += 1; a["in"] += i; a["out"] += o; a["cr"] += cr; a["w5"] += w5; a["w1"] += w1
            p = price_of(model)
            cost = (i * p[0] + o * p[1] + cr * p[2] + w5 * p[3] + w1 * p[4]) / 1e6 if p else 0.0
            a["cost_micro"] += int(cost * 1e6)
            a["cost_cr_micro"] += int((cr * p[2] / 1e6) * 1e6) if p else 0
            a["cost_out_micro"] += int((o * p[1] / 1e6) * 1e6) if p else 0
            a["cost_w_micro"] += int(((w5 * p[3] + w1 * p[4]) / 1e6) * 1e6) if p else 0
            ctx[key].append(i + cr + w5 + w1)
            d = t.astimezone(KST).strftime("%m-%d")
            per_day[d][kind + "_cost_micro"] += int(cost * 1e6)
            per_day[d][kind + "_n"] += 1
            sessions[kind].add(sid)

print(f"기간: {since.astimezone(KST):%Y-%m-%d} ~ {now.astimezone(KST):%Y-%m-%d} KST | 파일 {files}개 | 응답 {sum(a['n'] for a in agg.values())}건 | 메인 세션 {len(sessions['main'])}개")
tot = sum(a["cost_micro"] for a in agg.values()) / 1e6
print(f"API 정가 환산 합계: ${tot:,.0f} (참고치)")
print(f"{'모델':22} {'구분':5} {'응답':>6} {'출력(M)':>8} {'캐시읽기(M)':>11} {'캐시쓰기(M)':>11} {'비용$':>8} {'몫':>5} {'읽기몫':>6} {'출력몫':>6} {'쓰기몫':>6} {'컨텍스트 중앙/90%/최대(K)':>24}")
rows = []
for (model, kind), a in sorted(agg.items(), key=lambda x: -x[1]["cost_micro"]):
    c = a["cost_micro"] / 1e6
    xs = sorted(ctx[(model, kind)])
    med = statistics.median(xs) / 1000
    p90 = xs[int(len(xs) * 0.9) - 1] / 1000 if len(xs) >= 10 else xs[-1] / 1000
    share = c / tot if tot else 0
    f = lambda k: (a[k] / a["cost_micro"]) if a["cost_micro"] else 0
    print(f"{model[:22]:22} {kind:5} {a['n']:>6} {a['out']/1e6:>8.2f} {a['cr']/1e6:>11.1f} {(a['w5']+a['w1'])/1e6:>11.2f} {c:>8.0f} {share:>5.0%} {f('cost_cr_micro'):>6.0%} {f('cost_out_micro'):>6.0%} {f('cost_w_micro'):>6.0%} {med:>10.0f}/{p90:.0f}/{xs[-1]/1000:.0f}")
    rows.append({"model": model, "kind": kind, "n": a["n"], "out": a["out"], "cache_read": a["cr"], "cache_write": a["w5"] + a["w1"], "w1h": a["w1"], "cost": round(c, 2), "ctx_median": med, "ctx_p90": p90, "ctx_max": xs[-1] / 1000})
main_ctx = sorted(x for (m, k), v in ctx.items() if k == "main" for x in v)
if main_ctx:
    n = len(main_ctx)
    over = lambda th: sum(1 for x in main_ctx if x > th) / n
    print(f"메인 스레드 요청 {n}건의 컨텍스트 크기: 중앙 {statistics.median(main_ctx)/1000:.0f}K | 20만 초과 {over(200_000):.0%} | 40만 초과 {over(400_000):.0%} | 60만 초과 {over(600_000):.0%} | 80만 초과 {over(800_000):.0%}")
print("일자별 비용($, 메인/서브):", " ".join(f"{d}:{v['main_cost_micro']/1e6:.0f}/{v['sub_cost_micro']/1e6:.0f}" for d, v in sorted(per_day.items())))
print("기록에 effort 필드:", dict(effort_seen) or "없음")
if out_json:
    json.dump({"since": since.isoformat(), "until": now.isoformat(), "files": files, "total_cost": round(tot, 2), "rows": rows,
               "per_day": {d: dict(v) for d, v in sorted(per_day.items())}}, open(out_json, "w"), ensure_ascii=False, indent=1)
