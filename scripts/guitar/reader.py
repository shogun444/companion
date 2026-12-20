"""Local score reader. Coordinates are PDF points unless noted."""

import fitz, numpy as np, re, json, sys, functools, subprocess, io
from PIL import Image
from pathlib import Path
from collections import defaultdict


def runs(mask):
    edges = np.flatnonzero(np.diff(np.r_[False, mask, False].astype(int)))
    return list(zip(edges[::2], edges[1::2]))


def bitmap(page, scale, clip=None, threshold=155):
    pix = page.get_pixmap(
        colorspace=fitz.csGRAY, matrix=fitz.Matrix(scale, scale), clip=clip, alpha=False
    )
    return (
        np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width) < threshold
    )


def six(lines):
    ys = sorted(lines)
    for i in range(len(ys) - 5):
        row = ys[i : i + 6]
        d = (row[-1] - row[0]) / 5
        if d < 2 or np.max(abs(np.diff(row) - d)) > d * 0.13:
            continue
        if i and abs(row[0] - ys[i - 1] - d) < d * 0.18:
            continue
        if i + 6 < len(ys) and abs(ys[i + 6] - row[-1] - d) < d * 0.18:
            continue
        yield row[0], d


def detect(page, draw):
    hs = defaultdict(list)
    vs = []
    for g in draw:
        for item in g["items"]:
            if item[0] == "l":
                a, b = item[1:3]
                l, r = sorted([a.x, b.x])
                y, t = sorted([a.y, b.y])
            elif item[0] == "re":
                l, y, r, t = item[1]
            else:
                continue
            if t - y < 0.85 and r - l > 3:
                hs[round(y, 1)].append((l, r))
            if r - l < 2 and t - y > 10:
                vs.append((l, y, t))
    ys = [
        y for y, xs in hs.items() if sum(r - l for l, r in xs) > page.rect.width * 0.17
    ]
    systems = []
    for top, gap in six(ys):
        intervals = [
            z for y in ys if top - 0.2 <= y <= top + gap * 5 + 0.2 for z in hs[y]
        ]
        left = min(l for l, r in intervals)
        right = max(r for l, r in intervals)
        if right - left < gap * 12:
            continue
        cuts = [
            x
            for x, y, t in vs
            if abs(top - y) < gap * 0.2
            and abs(t - top - 5 * gap) < gap * 0.2
            and left + gap * 2 < x < right - gap * 1.1
        ]
        edges = [left]
        for x in sorted(cuts):
            if x - edges[-1] > gap * 0.95:
                edges.append(x)
        systems.append((top, gap, edges + [right]))
    if systems:
        return systems
    scale = min(1, 3200 / page.rect.width)
    im = bitmap(page, scale, threshold=207)
    im[:, im.mean(0) > 0.7] = False
    ys = [(a + b - 1) / 2 for a, b in runs(im.mean(1) > 0.28)]
    for y, g in six(ys):
        region = im[round(y) : round(y + 5 * g) + 1]
        cols = np.where(region.mean(0) > 0.12)[0]
        if not len(cols):
            continue
        edges = [cols[0]]
        for a, b in runs(
            bitmap(
                page,
                scale,
                fitz.Rect(0, y / scale, page.rect.width, (y + 5 * g) / scale),
                threshold=120,
            ).mean(0)
            > 0.88
        ):
            if b - a > g * 0.55:
                continue
            if a - edges[-1] > 2 * g and cols[-1] - a > g:
                edges.append((a + b) / 2)
        systems.append(
            (
                float(y / scale),
                float(g / scale),
                [float(x / scale) for x in edges + [cols[-1]]],
            )
        )
    return systems


def textmarks(raw, top, gap, edges):
    out = []
    for b in raw["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                if s["size"] > gap * 2.3:
                    continue
                for c in s["chars"]:
                    char = c["c"]
                    if char not in "0123456789xX()<>":
                        continue
                    x0, y0, x1, y1 = c["bbox"]
                    x = (x0 + x1) / 2
                    y = c["origin"][1] - s["size"] * 0.34
                    r = round((y - top) / gap)
                    if (
                        0 <= r <= 5
                        and abs(y - top - gap * r) < gap * 0.38
                        and edges[0] + gap * 1.3 < x < edges[-1]
                    ):
                        out.append((r + 1, x, char, False))
    return out


def normalize(im):
    rows, cols = np.where(im)
    if len(rows) < 4:
        return None
    a = im[rows.min() : rows.max() + 1, cols.min() : cols.max() + 1]
    h, w = a.shape
    return a[np.ix_(np.arange(26) * h // 26, np.arange(18) * w // 18)], w / h


@functools.lru_cache(None)
def templates():
    d = fitz.open()
    p = d.new_page(width=72, height=72)
    items = []
    for font in ("helv", "hebo", "tiro", "cour", "tibo"):
        for char in "0123456789X()":
            p.clean_contents()
            p.insert_text((9, 52), char, fontsize=48, fontname=font)
            a = bitmap(p, 1)
            mask, ratio = normalize(a)
            items.append((char, mask, ratio))
            p = d.new_page(width=72, height=72)
    return items


def classify(a):
    b = normalize(a)
    if b is None:
        return None
    mask, ratio = b
    scores = {}
    for ch, pat, r in templates():
        dist = np.mean(mask != pat) + 0.18 * abs(r - ratio)
        scores[ch] = min(scores.get(ch, 1), float(dist))
    choices = sorted(scores, key=scores.get)
    best = choices[0]
    err = scores[best]
    # A nine has an open lower left edge. Small serif digits often lose
    # the cross stroke when the tab line is removed.
    if (
        best == "0"
        and err > 0.18
        and mask[18:22, :6].mean() < 0.04
        and mask[18:22, 12:].mean() > 0.16
    ):
        return "9", True
    if err > 0.415:
        return None
    return best, bool(err > 0.245 or scores[choices[1]] - err < 0.037)


def optical(page, top, gap, edges):
    scale = min(6, 40 / gap)
    g = gap * scale
    marks = []
    origin = max(0, top - gap)
    above = 0.51 if page.get_images() else 0.68
    im = bitmap(page, scale, fitz.Rect(0, origin, page.rect.width, top + 6 * gap))
    for i in range(6):
        center = round((top + gap * i) * scale) - int(origin * scale)
        a = im[max(0, center - round(g * above)) : center + round(g * 0.53)].copy()
        cy = center - max(0, center - round(g * above))
        for y in range(len(a)):
            if abs(y - cy) > g * 0.14 and a[y].mean() < 0.22:
                continue
            for l, r in runs(a[y]):
                if r - l > g * 0.86:
                    a[y, l:r] = False
        # Stacked digits can touch above and below the string. Segment
        # columns through the centre before matching the full glyph.
        core = a[cy - round(0.475 * g) : cy + round(0.475 * g)] if above < 0.6 else a
        spans = []
        for l, r in runs(a.sum(0) > max(1, g * 0.04)):
            if r - l > g * 0.76 and above < 0.6:
                mask = core[:, l:r].sum(0) > max(1, g * 0.04)
                for x, y in runs(~mask):
                    if x and y < len(mask) and y - x < 0.07 * g:
                        mask[x:y] = True
                spans.extend((l + x, l + y) for x, y in runs(mask))
            else:
                spans.append((l, r))
        for l, r in spans:
            if not g * 0.105 < r - l < g * 1.1:
                continue
            x = (l + r) / 2 / scale
            if x < edges[0] + 1.8 * gap or any(abs(e - x) < gap * 0.32 for e in edges):
                continue
            cell = a[:, l:r].copy()
            bands = runs(cell.any(1))
            if not bands:
                continue
            lo, hi = max(bands, key=lambda z: z[1] - z[0])
            if not g * 0.48 < hi - lo < g * 1.12 or not lo <= cy <= hi:
                continue
            ans = classify(cell[lo:hi])
            if ans:
                marks.append((i + 1, x, *ans))
    return marks


def digits(marks, gap):
    result = []
    for string in range(1, 7):
        chars = sorted(set((x, c, u) for r, x, c, u in marks if r == string))
        k = 0
        while k < len(chars):
            x, c, bad = chars[k]
            k += 1
            if c in "()<>":
                continue
            tie = k > 1 and chars[k - 2][1] == "(" and x - chars[k - 2][0] < gap
            if c in "12" and k < len(chars):
                nx, nc, nb = chars[k]
                if nc.isdigit() and nx - x < gap * 0.96 and int(c + nc) <= 24:
                    c += nc
                    x = (x + nx) / 2
                    bad |= nb
                    k += 1
            # A narrow right parenthesis may be classified as a serif one.
            # Discard it only when it mirrors the opening mark.
            if tie and k < len(chars) and chars[k][1] == "1":
                distance = chars[k][0] - x
                opening = chars[k - len(c) - 1][0]
                if (
                    0 < distance < 1.45 * gap
                    and abs(distance - (x - opening)) < 0.22 * gap
                ):
                    k += 1
            harmonic = any(
                ch == "<" and 0 < x - pos < gap * 1.9 for pos, ch, _ in chars
            )
            result.append(
                (x, string, int(c) if c.isdigit() else "x", tie, bad, harmonic)
            )
    return sorted(result)


def columns(notes, g):
    clusters = []
    for n in notes:
        if (
            not clusters
            or n[0] - clusters[-1][0][0] > g * 0.62
            or any(z[1] == n[1] for z in clusters[-1])
        ):
            clusters.append([])
        clusters[-1].append(n)
    return clusters


def rhythm(clusters, right, g, total):
    # Enumerate legal subdivisions within the meter and minimize the engraving-width error.
    n = len(clusters)
    if n <= 1:
        return [0] * n
    x = np.array([np.median([v[0] for v in a]) for a in clusters] + [right])
    widths = np.diff(x)
    # A repeated figure should have the same rhythm on both beats.
    if (
        n % 2 == 0
        and total % 2 == 0
        and n >= 6
        and abs(widths[n // 2 - 1] - widths[-1]) < g * 1.8
        and (
            np.allclose(widths[: n // 2 - 1], widths[n // 2 : -1], rtol=0.12)
            or (
                np.allclose(widths[:2], widths[n // 2 : n // 2 + 2], rtol=0.08)
                and all(
                    [v[1:3] for v in a] == [v[1:3] for v in b]
                    for a, b in zip(clusters, clusters[n // 2 :])
                )
            )
        )
    ):
        pattern = rhythm(clusters[: n // 2], x[n // 2] + 0.28 * g, g, total // 2)
        return pattern + [v + total // 2 for v in pattern]
    widths[-1] = max(0.6 * widths[-1], widths[-1] - 0.28 * g)
    if total % n == 0 and widths.max() < 1.48 * widths.min():
        return list(range(0, total, total // n))
    # Engraving often uses square-root spacing for short notes. Prefer
    # that fit only when every inferred duration lands on an integer.
    squared = widths**2
    fitted = squared * total / squared.sum()
    if (
        np.all(np.abs(fitted - np.round(fitted)) < 0.14)
        and fitted.min() >= 0.9
        and sum(np.round(fitted)) == total
    ):
        return [int(t) for t in np.cumsum(np.r_[0, np.round(fitted[:-1])])]
    target = widths * total / widths.sum()
    best = {0: (0, [])}
    for j, w in enumerate(target):
        new = {}
        for t, (cost, seq) in best.items():
            for length in range(1, total + 1 - t - (n - j - 1)):
                val = cost + ((length - w) / max(1, w**0.55)) ** 2
                if length not in (1, 2, 4, 8, 16):
                    val += 0.16 if length in (3, 6, 12) else 0.9
                if t % 2 and length > 1:
                    val += 0.13
                if length >= 4 and t % 4:
                    val += 0.18
                if t + length not in new or new[t + length][0] > val:
                    new[t + length] = (val, seq + [t])
        best = new
    return best[total][1]


def header(p, top):
    s = p.get_text()[:900]
    if not s.strip():
        scale = min(4, 3000 / p.rect.width)
        a = p.get_pixmap(
            matrix=fitz.Matrix(scale, scale), clip=fitz.Rect(0, 0, p.rect.width, top)
        )
        try:
            s = subprocess.run(
                ["node", str(Path(__file__).with_name("header.mjs"))],
                input=a.tobytes("png"),
                capture_output=True,
                timeout=20,
            ).stdout.decode("utf8", "replace")
        except (OSError, subprocess.TimeoutExpired):
            pass
    capo = re.search(r"capo\D{0,10}(\d{1,2})", s, re.I)
    bpm = re.search(r"(?:=|tempo\s*:?|bpm\s*:?)\s*(\d{2,3})", s, re.I)
    tuning = next(
        (
            t
            for t in ["Drop D", "Open G", "Open D", "DADGAD", "Standard"]
            if t.lower() in s.lower()
        ),
        None,
    )
    custom = re.search(r"(?m)^([A-G]{6})\s*$", s)
    return dict(
        capo=int(capo[1]) if capo and int(capo[1]) <= 12 else None,
        bpm=int(bpm[1]) if bpm and 30 <= int(bpm[1]) <= 220 else None,
        tuning=tuning,
        tuningHint=custom[1] if custom else None,
    )


def meter(page, top, gap, left):
    # Compare stacked time-signature outlines. A 4 has a closed counter,
    # a 3 has none. Only infer 3/4 for a narrow open upper glyph.
    shapes = [
        a
        for a in page.get_drawings()
        if left < a["rect"].x0 < left + 7 * gap
        and top - 15 * gap < a["rect"].y0 < top - 3 * gap
        and 1.15 * gap < a["rect"].height < 1.6 * gap
    ]
    for a in shapes:
        r = a["rect"]
        for b in shapes:
            q = b["rect"]
            if (
                abs(q.y0 - r.y1) < gap * 0.12
                and abs(q.x0 - r.x0) < gap * 0.15
                and 0.75 < r.width / q.height < 0.82
                and 0.83 < q.width / q.height < 0.9
            ):
                return 3
    return 4


def open_score(data):
    if data.startswith(b"%PDF-"):
        return fitz.open(stream=data, filetype="pdf")
    with Image.open(io.BytesIO(data), formats=["PNG", "JPEG", "WEBP"]) as im:
        if im.width * im.height > 12000000:
            raise ValueError("Use a screenshot under 12 megapixels.")
        rgb = im.convert("RGBA")
        paper = Image.new("RGB", rgb.size, "white")
        paper.paste(rgb, mask=rgb.getchannel("A"))
        out = io.BytesIO()
        paper.save(out, "PNG")
        doc = fitz.open()
        page = doc.new_page(width=im.width, height=im.height)
        page.insert_image(page.rect, stream=out.getvalue())
        return doc


def read(data, title="Imported score", progress=None):
    doc = open_score(data)
    if doc.needs_pass or not 1 <= len(doc) <= 150:
        raise ValueError("Use an unlocked PDF with 1–150 pages.")
    score = dict(
        title=title,
        bars=0,
        notes=[],
        pages=[],
        review=[],
        skipped=[],
        optical=[],
        capo=None,
        bpm=None,
        tuning=None,
    )
    previous = {}
    gap0 = None
    for page in doc:
        if page.rect.width * page.rect.height > 12000000:
            raise ValueError("Page dimensions are too large.")
        if progress:
            progress(page.number + 1, len(doc))
        raw = page.get_text("rawdict", flags=0)
        systems = detect(page, page.get_drawings())
        if systems:
            if not gap0:
                score.update(header(page, systems[0][0]))
                score["beats"] = meter(
                    page, systems[0][0], systems[0][1], systems[0][2][0]
                )
                if score["tuningHint"]:
                    # Some PDF writers draw the accidental beside the string
                    # letter as an outline instead of encoding it as text.
                    top, gap, edges = systems[0]
                    names = list(score["tuningHint"])
                    for drawing in page.get_drawings():
                        r = drawing["rect"]
                        i = round(((r.y0 + r.y1) / 2 - top) / gap)
                        if (
                            0 <= i < 6
                            and edges[0] - gap * 2 < r.x0 < r.x1 < edges[0]
                            and 0.9 * gap < r.height < 1.3 * gap
                            and 0.25 * gap < r.width < 0.5 * gap
                            and len(drawing["items"]) > 35
                        ):
                            names[i] = names[i][0] + "#"
                    score["tuningHint"] = "".join(names)
                total = score["beats"] * 4
                gap0 = max(g for _, g, _ in systems) / page.rect.width
            normal = max(g for _, g, _ in systems)
            systems = [s for s in systems if s[1] >= normal * 0.82 or len(s[2]) > 2]
        prior = score["bars"]
        for top, gap, edges in systems:
            marks = textmarks(raw, top, gap, edges)
            opt = not marks
            if opt:
                marks = optical(page, top, gap, edges)
                if page.number + 1 not in score["optical"]:
                    score["optical"].append(page.number + 1)
            notes = digits(marks, gap)
            for i, (l, r) in enumerate(zip(edges, edges[1:])):
                group = columns([pt for pt in notes if l <= pt[0] < r], gap)
                if not group and i == 0 and r - l < gap * 11:
                    continue
                if not group and len(edges) == 2 and not marks:
                    continue
                score["bars"] += 1
                b = score["bars"]
                check = opt or not group
                if len(group) > total:
                    check = True
                    while len(group) > total:
                        a = min(
                            range(len(group) - 1),
                            key=lambda k: group[k + 1][0][0] - group[k][0][0],
                        )
                        group[a].extend(group.pop(a + 1))
                ticks = rhythm(group, r, gap, total)
                for tick, cluster in zip(ticks, group):
                    lowest = max(item[1] for item in cluster)
                    seen = set()
                    for x, string, fret, tie, bad, harmonic in cluster:
                        if string in seen:
                            check = True
                            continue
                        seen.add(string)
                        last = previous.get(string)
                        linked = bool(
                            tie
                            and fret != "x"
                            and last
                            and last["fret"] == fret
                            and b - last["bar"] <= 1
                        )
                        bad = bool(bad or (tie and not linked))
                        check |= bad
                        n = dict(
                            bar=b,
                            tick=tick,
                            string=string,
                            fret=fret,
                            tie=bool(linked),
                            unsure=bad,
                            harmonic=bool(harmonic),
                        )
                        if len(cluster) > 1 and lowest >= 4:
                            n["voice"] = "Bass" if string == lowest else "Melody"
                        if linked:
                            last["duration"] = (
                                (b - last["bar"]) * total + tick - last["tick"]
                            )
                        previous[string] = n
                        score["notes"].append(n)
                if check:
                    score["review"].append(b)
        if score["bars"] == prior:
            score["skipped"].append(page.number + 1)
        else:
            score["pages"].append(
                dict(page=page.number + 1, start=prior + 1, end=score["bars"])
            )
    if not score["notes"]:
        raise ValueError(
            "No readable six-string tab found. Try a clearer export or crop a system with image import."
        )
    return score


def looks_like_tab(data):
    doc = open_score(data)
    if doc.needs_pass or not 1 <= len(doc) <= 150:
        return False
    for page in list(doc.pages(stop=min(2, len(doc)))):
        if page.rect.width * page.rect.height > 12000000:
            return False
        for system in detect(page, page.get_drawings())[:2]:
            marks = textmarks(page.get_text("rawdict", flags=0), *system) or optical(
                page, *system
            )
            if len(marks) >= 4 and len({mark[0] for mark in marks}) >= 2:
                return True
    return False


if __name__ == "__main__":
    try:
        data = sys.stdin.buffer.read()
        result = {"tab": looks_like_tab(data)} if "--probe" in sys.argv else read(data)
        print(json.dumps(result, separators=(",", ":")))
    except ValueError as ex:
        print(json.dumps({"error": str(ex)[:200]}))
    except Exception:
        print(
            json.dumps(
                {
                    "error": "Could not read this score. Try a clear six-string tab export."
                }
            )
        )
