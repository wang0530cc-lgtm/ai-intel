#!/usr/bin/env python3
import datetime
import http.client
import json
import os
import re
import ssl
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

TZ_BJ = datetime.timezone(datetime.timedelta(hours=8))
NOW_BJ = datetime.datetime.now(TZ_BJ)
NOW_STR = NOW_BJ.strftime("%Y-%m-%dT%H:%M+08:00")

REGIONS = ["us", "gb", "jp", "kr", "ca", "au", "sg", "de", "hk", "cn"]
TRACKED_IOS_APPS = [
    ("Character.AI", "1671705818"),
    ("Talkie", "6740326134"),
    ("Zeta", "1619030760"),
    ("Replika", "1158555867"),
    ("Chai", "1544750895"),
    ("Janitor AI", "6692609366"),
    ("Nomi", "6450270929"),
    ("Kindroid", "6451038161"),
    ("PolyBuzz", "6449190344"),
    ("Tolan", "6477549878"),
    ("Meta Muse", "6760173601"),
    ("Sekai", "6504506653"),
    ("猫箱", "6475000292"),
]

RSS_FEEDS = [
    ("Apple Dev News", "https://developer.apple.com/news/rss/news.rss"),
    ("Google News EN", "https://news.google.com/rss/search?q=%22AI+companion%22+OR+%22Character.AI%22+OR+%22Replika%22+OR+%22Talkie+AI%22+when:2d&hl=en-US&gl=US&ceid=US:en"),
    ("Google News KR", "https://news.google.com/rss/search?q=%EC%BA%90%EB%A6%AD%ED%84%B0%EC%B1%97+OR+%EC%8A%A4%EC%BA%90%ED%84%B0%EB%9E%A9+when:2d&hl=ko&gl=KR&ceid=KR:ko"),
    ("Google News JP", "https://news.google.com/rss/search?q=AI%E3%82%AD%E3%83%A3%E3%83%A9%E3%82%AF%E3%82%BF%E3%83%BC+OR+%E3%82%AD%E3%83%A3%E3%83%A9%E3%81%B7+when:2d&hl=ja&gl=JP&ceid=JP:ja"),
]

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; AICompanionIntelBot/1.0)"}


def direct_get_text(url: str, timeout: int = 15) -> str:
    parsed = urllib.parse.urlparse(url)
    host = parsed.hostname
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    path = parsed.path or "/"
    if parsed.query:
        path = f"{path}?{parsed.query}"

    ctx = ssl.create_default_context()
    if parsed.scheme == "https":
        conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
    else:
        conn = http.client.HTTPConnection(host, port, timeout=timeout)
    try:
        conn.request("GET", path, headers=HEADERS)
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8", errors="replace")
        if resp.status >= 400:
            raise RuntimeError(f"HTTP {resp.status} for {host}{path}")
        return raw
    finally:
        conn.close()


def gemini_post_json(path: str, payload_bytes: bytes, timeout: int = 90) -> tuple[int, str]:
    ctx = ssl.create_default_context()
    conn = http.client.HTTPSConnection("generativelanguage.googleapis.com", 443, timeout=timeout, context=ctx)
    try:
        conn.request("POST", path, body=payload_bytes, headers={"Content-Type": "application/json"})
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8", errors="replace")
        return resp.status, raw
    finally:
        conn.close()


def scan_app_store() -> tuple[dict, list[str]]:
    ids = ",".join(app_id for _, app_id in TRACKED_IOS_APPS)
    id_to_name = {app_id: name for name, app_id in TRACKED_IOS_APPS}
    matrix = {name: [] for name, _ in TRACKED_IOS_APPS}
    gaps = []

    for cc in REGIONS:
        url = f"https://itunes.apple.com/lookup?id={ids}&country={cc}"
        try:
            raw = direct_get_text(url, timeout=15)
            found_ids = {str(item.get("trackId")) for item in json.loads(raw).get("results", [])}
            for app_id, name in id_to_name.items():
                matrix[name].append("1" if app_id in found_ids else "0")
        except Exception as e:
            gaps.append(f"Apple Lookup ({cc}) 请求失败: {type(e).__name__}")
            for name in matrix:
                matrix[name].append("E")

    return {k: "".join(v) for k, v in matrix.items()}, gaps


def scan_rss() -> tuple[list[dict], list[str]]:
    items = []
    gaps = []
    for label, url in RSS_FEEDS:
        try:
            xml_text = direct_get_text(url, timeout=15)
            root = ET.fromstring(xml_text)
            for item in root.findall(".//item")[:10]:
                title = (item.findtext("title") or "").strip()
                link = (item.findtext("link") or "").strip()
                pub = (item.findtext("pubDate") or "").strip()
                if title and link:
                    items.append({"source": label, "title": title, "url": link, "pubDate": pub})
        except Exception as e:
            gaps.append(f"{label} RSS 获取失败: {type(e).__name__}")
    return items, gaps


def list_available_models(api_key: str) -> list[str]:
    try:
        raw = direct_get_text(f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}", timeout=15)
        data = json.loads(raw)
        names = []
        for m in data.get("models", []):
            methods = m.get("supportedGenerationMethods") or []
            if "generateContent" in methods:
                n = (m.get("name") or "").removeprefix("models/")
                if n and "tts" not in n.lower() and "deep-research" not in n.lower():
                    names.append(n)
        return names
    except Exception:
        return []


def parse_json_text(raw_text: str) -> dict:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


def call_gemini(current_data: dict, store_matrix: dict, rss_items: list[dict], gaps: list[str]) -> dict:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("未配置 GEMINI_API_KEY")

    prompt = f"""你是「AI 陪伴情报局」的主编。当前北京时间：{NOW_STR}。
请根据最新抓取的【10区商店实测数据】和【近48小时新闻线索】，增量更新现有的 `data.json`。

严格遵守以下红线：
1. 只写事实、来源和事件阶段判断，严禁写对任何特定公司（含心辰、Mira、Delulu）的影响分析或推测；严禁写「本站实测/本站扩大范围」等工作日志。
2. 时间一律用北京时间（UTC+8），只能用 `YYYY-MM-DDTHH:MM+08:00`、`YYYY-MM-DD` 或 `YYYY-MM`。
3. category 只能取：商店变化 / 政策与审核 / 监管诉讼 / 团队应对 / 资本与经营。
4. importance 只能取：重点 / 一般。verify 只能取：已核原文 / 未核原文 / 说法冲突（仅读到 RSS 标题和摘要时标「未核原文」）。
5. 严格去重：已有事件只追加新进展节点，不重复建事件；无实质新事实的普通新闻直接忽略，宁缺毋滥。
6. 每次必更新 `meta.lastChecked` 为 `{NOW_STR}`，并把本轮 `store_matrix` 同步更新到 `store.apps` 对应产品的 `v` 字段及 `store.checkedAt`。
7. 只有在有实质新增事件或新节点时，才更新 `meta.lastUpdated` 并在 `log` 数组最前面加一条简短修订记录。
8. 直接输出合法的完整 `data.json`（JSON 对象），不要包含 Markdown 代码块或任何多余文字。

【本轮 10区 App Store 实测结果 (us,gb,jp,kr,ca,au,sg,de,hk,cn)】
{json.dumps(store_matrix, ensure_ascii=False)}

【本轮抓取到的新闻线索】
{json.dumps(rss_items, ensure_ascii=False)}

【本轮抓取缺口】
{json.dumps(gaps, ensure_ascii=False)}

【当前 data.json】
{json.dumps(current_data, ensure_ascii=False)}
"""

    preferred = [
        "gemini-flash-latest",
        "gemini-flash-lite-latest",
        "gemini-2.5-flash",
        "gemini-2.5-pro",
        "gemini-pro-latest",
    ]
    avail = list_available_models(api_key)
    if avail:
        print(f"可用文本模型: {avail}", file=sys.stderr)

    candidates = []
    for m in preferred:
        if not avail or m in avail:
            candidates.append(m)
    for m in avail:
        if m not in candidates:
            candidates.append(m)

    last_err = None
    for model_name in candidates:
        use_json_mode = not model_name.lower().startswith("gemma")
        gen_cfg = {"temperature": 0.2}
        if use_json_mode:
            gen_cfg["responseMimeType"] = "application/json"

        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": gen_cfg,
        }
        body_bytes = json.dumps(payload).encode("utf-8")
        path = f"/v1beta/models/{model_name}:generateContent?key={api_key}"

        try:
            status, raw_body = gemini_post_json(path, body_bytes, timeout=90)
            if status >= 400:
                print(f"模型 {model_name} 失败 ({status}): {raw_body[:300]}", file=sys.stderr)
                last_err = RuntimeError(f"HTTP {status} on {model_name}")
                if status in (400, 404, 429):
                    continue
                raise last_err

            resp_json = json.loads(raw_body)
            text = resp_json["candidates"][0]["content"]["parts"][0]["text"]
            return parse_json_text(text)
        except Exception as e:
            print(f"模型 {model_name} 异常: {type(e).__name__}: {e}", file=sys.stderr)
            last_err = e
            continue

    if last_err:
        raise last_err
    raise RuntimeError("无可用 Gemini 模型")


def validate_data(obj: dict) -> list[str]:
    errs = []
    allowed_cats = {"商店变化", "政策与审核", "监管诉讼", "团队应对", "资本与经营"}
    allowed_verify = {"已核原文", "未核原文", "说法冲突"}
    forbidden = ["对心辰", "对Mira", "对Delulu", "本站实测", "本站扩大范围"]
    time_re = re.compile(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+08:00|\d{4}-\d{2}-\d{2}|\d{4}-\d{2})$")

    if not isinstance(obj.get("meta"), dict) or not obj["meta"].get("lastChecked"):
        errs.append("缺少 meta.lastChecked")
    if not isinstance(obj.get("events"), list):
        errs.append("events 必须是数组")

    raw = json.dumps(obj, ensure_ascii=False)
    for w in forbidden:
        if w in raw:
            errs.append(f"命中禁用表述: {w}")

    for ev in obj.get("events", []):
        if ev.get("category") not in allowed_cats:
            errs.append(f"{ev.get('id')} 分类非法: {ev.get('category')}")
        if ev.get("importance") not in {"重点", "一般"}:
            errs.append(f"{ev.get('id')} importance 非法")
        for n in ev.get("nodes", []):
            if not time_re.match(n.get("at", "")):
                errs.append(f"{ev.get('id')} 时间格式非法: {n.get('at')}")
            if n.get("verify") not in allowed_verify:
                errs.append(f"{ev.get('id')} verify 非法: {n.get('verify')}")
    return errs


def main():
    data_path = Path("data.json")
    current_data = json.loads(data_path.read_text(encoding="utf-8"))

    store_matrix, store_gaps = scan_app_store()
    rss_items, rss_gaps = scan_rss()
    all_gaps = store_gaps + rss_gaps

    updated = call_gemini(current_data, store_matrix, rss_items, all_gaps)
    errs = validate_data(updated)
    if errs:
        print("校验失败，放弃写入：", errs, file=sys.stderr)
        sys.exit(1)

    data_path.write_text(json.dumps(updated, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"更新成功：{NOW_STR}，当前事件数 {len(updated.get('events', []))}")


if __name__ == "__main__":
    main()
