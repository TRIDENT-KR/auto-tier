"""지난 N일 메인 세션에서 (1) 강도별 응답당 출력 토큰 (2) 사람이 보낸 질문 수·길이 (3) 질문 하나가 만든 요청 수를 센다(읽기 전용).
usage: effort_stats.py <projects_dir> <project_prefix> <days> <now_iso>"""
import collections, datetime, glob, json, os, statistics, sys
root, prefix, days, now_iso = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
now = datetime.datetime.fromisoformat(now_iso); since = now - datetime.timedelta(days=days)
seen = set(); by = collections.defaultdict(lambda: collections.Counter())
prompts = []; steps_per_prompt = []; first_prompts = []
for proj in sorted(glob.glob(os.path.join(root, prefix + "*"))):
    for path in glob.glob(os.path.join(proj, "*.jsonl")):
        if datetime.datetime.fromtimestamp(os.path.getmtime(path), datetime.timezone.utc) < since: continue
        cur = None; got_first = False
        for line in open(path, encoding="utf-8", errors="replace"):
            try: r = json.loads(line)
            except Exception: continue
            ts = r.get("timestamp")
            try: t = datetime.datetime.fromisoformat(ts.replace("Z", "+00:00"))
            except Exception: continue
            if t < since or r.get("isSidechain"): continue
            m = r.get("message")
            if r.get("type") == "user" and isinstance(m, dict) and not r.get("isMeta"):
                c = m.get("content"); text = None
                if isinstance(c, str): text = c
                elif isinstance(c, list) and not any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
                    text = " ".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
                if text is not None:
                    text = text.strip()
                    if text and not text.startswith("<") and "This session is being continued" not in text[:80]:
                        if cur is not None: steps_per_prompt.append(cur)
                        cur = 0; prompts.append(len(text))
                        if not got_first: first_prompts.append(len(text)); got_first = True
            if isinstance(m, dict) and isinstance(m.get("usage"), dict) and r.get("type") == "assistant":
                mid = m.get("id")
                if mid in seen or m.get("model") == "<synthetic>": continue
                seen.add(mid)
                if cur is not None: cur += 1
                u = m["usage"]; k = (m.get("model"), r.get("effort") or "?")
                a = by[k]; a["n"] += 1; a["out"] += u.get("output_tokens", 0) or 0
                a["ctx"] += (u.get("input_tokens", 0) or 0) + (u.get("cache_read_input_tokens", 0) or 0) + (u.get("cache_creation_input_tokens", 0) or 0)
        if cur is not None: steps_per_prompt.append(cur)
print("메인 대화 — 모델·강도별 응답당 출력 토큰")
for (model, eff), a in sorted(by.items(), key=lambda x: -x[1]["n"]):
    if a["n"] < 20: continue
    print(f"  {str(model):20} {eff:7} 응답 {a['n']:>5} | 응답당 출력 {a['out']/a['n']:>6.0f} 토큰 | 응답당 컨텍스트 {a['ctx']/a['n']/1000:>5.0f}K")
p = sorted(prompts)
print(f"사람이 보낸 질문 {len(p)}건 | 길이 중앙 {statistics.median(p):.0f}자 | 12자 이하 {sum(1 for x in p if x<=12)/len(p):.0%} | 100자 이하 {sum(1 for x in p if x<=100)/len(p):.0%} | 평균 {statistics.mean(p):.0f}자 | 90% {p[int(len(p)*0.9)]}자")
s = sorted(steps_per_prompt)
print(f"질문 하나가 만든 요청 수: 중앙 {statistics.median(s):.0f} | 평균 {statistics.mean(s):.1f} | 90% {s[int(len(s)*0.9)]} | 최대 {s[-1]}")
f = sorted(first_prompts)
print(f"세션 첫 질문 {len(f)}건 | 길이 중앙 {statistics.median(f):.0f}자 | 90% {f[int(len(f)*0.9)-1]}자")
