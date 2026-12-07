# Checks the WCAG contrast of every token pair the design relies on.
# Usage: python -I contrast.py
def lum(hex_color: str) -> float:
    rgb = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]

    def channel(c: float) -> float:
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (channel(c) for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ratio(a: str, b: str) -> float:
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


LIGHT = dict(wall="#F4F1EA", paper="#FBF9F4", ink="#1E1A16", ink2="#4F4840", muted="#6B6357",
             line="#DAD3C6", line_strong="#857C6E", accent="#8A2E20", on_accent="#FBF9F4",
             btn="#1E1A16", on_btn="#FBF9F4", danger="#B3261E", on_vitrine="#F1C9B8", vitrine="#0D0B09")
DARK = dict(wall="#100D0A", paper="#171310", ink="#E8DFD0", ink2="#CFC3B0", muted="#A89C89",
            line="#2C251D", line_strong="#7A7062", accent="#E6A794", on_accent="#171310",
            btn="#E8DFD0", on_btn="#171310", danger="#F28B7D", on_vitrine="#F1C9B8", vitrine="#0D0B09")

CHECKS = [
    ("ink on wall", "ink", "wall", 4.5), ("ink on paper", "ink", "paper", 4.5),
    ("ink-2 on wall", "ink2", "wall", 4.5), ("ink-2 on paper", "ink2", "paper", 4.5),
    ("muted on wall", "muted", "wall", 4.5), ("muted on paper", "muted", "paper", 4.5),
    ("accent on wall (text)", "accent", "wall", 4.5), ("accent on paper (text)", "accent", "paper", 4.5),
    ("on-accent on accent (seal)", "on_accent", "accent", 4.5),
    ("on-btn on btn (primary button)", "on_btn", "btn", 4.5),
    ("danger on wall (error text)", "danger", "wall", 4.5),
    ("line-strong on wall (control outline 3:1)", "line_strong", "wall", 3.0),
    ("line-strong on paper (control outline 3:1)", "line_strong", "paper", 3.0),
    ("on-vitrine on vitrine (tag on image)", "on_vitrine", "vitrine", 4.5),
]

failed = 0
for name, t in (("浅色", LIGHT), ("暗厅", DARK)):
    print(f"== {name}")
    for label, fg, bg, minimum in CHECKS:
        value = ratio(t[fg], t[bg])
        ok = value >= minimum
        failed += not ok
        print(f"  {'ok  ' if ok else 'FAIL'} {value:5.2f}:1 (min {minimum}) {label}  {t[fg]} on {t[bg]}")
print("FAILURES:", failed)
