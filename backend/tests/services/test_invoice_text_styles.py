"""Highlight styles and the bill's font for Modern and Classic (#1307 PR 2).

Naina's proposal on #1307: the owner styles a *part* of every bill once (the serial /
IMEI line, the item description, the item name) from preset choices, and picks one
font for the whole bill (Noto Sans or Noto Serif). Standard is covered by
``test_standard_invoice_golden.py``: it never changes.
"""

from __future__ import annotations

import shutil
import subprocess
from io import BytesIO

import pytest
import weasyprint

from src.services import pdf_paper
from src.services.pdf_templates import _build_invoice_html
from src.services.pdf_templates.design_parts import SERIF_FONT, text_styles_css
from src.services.pdf_templates.invoice_classic import CLASSIC_TEXT_TARGETS
from src.services.pdf_templates.invoice_design import (
    INVOICE_ACCENTS,
    PART_COLOURS,
    TEXT_COLOURS,
    InvoiceDesign,
    PartStyle,
    TextStyles,
    design_for,
    resolve_design,
    resolve_text_styles,
)
from src.services.pdf_templates.invoice_modern import text_style_targets
from src.models.company import CompanyProfile
from tests.services.test_invoice_designs import (
    _item_rows,
    _line_text,
    _lines,
    _sample,
    _sample_bill,
    _walk,
)
from tests.services.test_pdf_paper import _accounts, _overflows

SELECTORS = {
    "modern": {"item_name": ".items td.item > b", "description": ".items .sub.desc", "serials": ".items .sub.serials"},
    "classic": {"item_name": ".lines td.item > b", "description": ".lines .sub.desc", "serials": ".lines .sub.serials"},
}
# What "Black" and "Design colour" print as: the design's own ink and its accent.
# Classic has no accent colour, so its design colour is black too.
INK = {"modern": "#1f2937", "classic": "#000000"}


def _design(name: str, accent: str = "blue", **styles) -> InvoiceDesign:
    return InvoiceDesign(name, accent, "left", resolve_text_styles(styles))


def _html(design: InvoiceDesign, **kw) -> str:
    invoice, products, serials = _sample(**kw)
    return _build_invoice_html(invoice, products, _accounts(), serials=serials, design=design)


def _style_block(html: str) -> str:
    return html.split("<style>", 1)[1].split("</style>", 1)[0]


# ---------------------------------------------------------------------------
# Stored values
# ---------------------------------------------------------------------------

def test_naina_s_preset_colours():
    assert TEXT_COLOURS == {"grey": "#4b5563", "red": "#b91c1c", "green": "#15803d", "blue": "#1d4ed8"}
    assert PART_COLOURS == {
        "serials": ("black", "design", "red", "green"),
        "description": ("black", "grey", "design", "red", "green", "blue"),
        "item_name": ("black", "design", "red", "green"),
    }


def test_nothing_stored_means_nothing_chosen():
    assert design_for(CompanyProfile(name="x", address="")).text_styles == TextStyles()
    assert resolve_text_styles(None) == TextStyles()
    assert resolve_text_styles("bold") == TextStyles()
    assert TextStyles().is_default()
    assert TextStyles().as_dict() == {}


def test_unknown_or_wrong_values_are_ignored_not_fatal():
    # An older app, or a rolled-back release, reading newer keys must still print.
    styles = resolve_text_styles({
        "serials": {"bold": True, "colour": "grey", "underline": True, "size": "same", "glow": True},
        "description": {"bold": "yes", "italic": 1, "colour": "#ff0000", "size": "huge", "underline": False},
        "item_name": ["bold"],
        "total_due": {"bold": True},
        "font": "Comic Sans",
    })
    assert styles == TextStyles(
        serials=PartStyle(bold=True),  # grey is a description colour; underline and size are description only
        description=PartStyle(underline=False),
    )


def test_styles_round_trip_through_what_is_stored():
    raw = {
        "serials": {"bold": True, "colour": "red"},
        "description": {"italic": False, "underline": True, "colour": "blue", "size": "same"},
        "item_name": {"bold": False},
        "font": "serif",
    }
    assert resolve_text_styles(raw).as_dict() == raw
    assert design_for(CompanyProfile(name="x", address="", invoice_design="modern", invoice_text_styles=raw)).text_styles == resolve_text_styles(raw)


# ---------------------------------------------------------------------------
# Nothing chosen: each design prints exactly as it did before this change
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("name", ["modern", "classic"])
@pytest.mark.parametrize("font", [None, "sans"])
def test_nothing_chosen_prints_the_design_unchanged(name, font):
    plain = _html(InvoiceDesign(name, "maroon", "centre"))
    styles = TextStyles(font=font)
    assert _html(InvoiceDesign(name, "maroon", "centre", styles)) == plain
    assert "Noto Serif" not in plain


# ---------------------------------------------------------------------------
# Each option, in both designs
# ---------------------------------------------------------------------------

def _options():
    for name in ("modern", "classic"):
        for part in ("serials", "description", "item_name"):
            for key, value, decl in (
                ("bold", True, "font-weight: 700;"),
                ("bold", False, "font-weight: 400;"),
                ("italic", True, "font-style: italic;"),
                ("italic", False, "font-style: normal;"),
            ):
                yield pytest.param(name, part, key, value, decl, id=f"{name}-{part}-{key}-{value}")
            for colour in PART_COLOURS[part]:
                hex_ = {"black": INK[name], "design": INK[name] if name == "classic" else "#1a56db"}.get(colour) or TEXT_COLOURS[colour]
                yield pytest.param(name, part, "colour", colour, f"color: {hex_};", id=f"{name}-{part}-colour-{colour}")
        for value, decl in ((True, "text-decoration: underline;"), (False, "text-decoration: none;")):
            yield pytest.param(name, "description", "underline", value, decl, id=f"{name}-description-underline-{value}")
        same = "font-size: 9px; line-height: 13px;" if name == "modern" else "font-size: 9px; line-height: 1.4;"
        yield pytest.param(name, "description", "size", "same", same, id=f"{name}-description-size-same")


@pytest.mark.parametrize("name,part,key,value,decl", list(_options()))
def test_each_option_styles_its_part_in_both_designs(name, part, key, value, decl):
    css = _style_block(_html(_design(name, **{part: {key: value}})))
    plain = _style_block(_html(InvoiceDesign(name)))
    rule = f"{SELECTORS[name][part]} {{ {decl} }}"
    # Exactly this one rule was added, at the end of the design's own CSS so it wins.
    assert css.rstrip().endswith(rule)
    at = css.rindex(rule)
    assert css[:at].rstrip(" ").rstrip("\n") + css[at + len(rule):] in (plain, plain.rstrip("\n"))


def test_smaller_is_the_designs_own_description_size():
    assert _html(_design("modern", description={"size": "smaller"})) == _html(InvoiceDesign("modern"))
    assert _html(_design("classic", description={"size": "smaller"})) == _html(InvoiceDesign("classic"))


@pytest.mark.parametrize("accent", sorted(INVOICE_ACCENTS))
def test_design_colour_is_modern_s_accent(accent):
    css = _style_block(_html(_design("modern", accent, serials={"colour": "design"})))
    assert f".items .sub.serials {{ color: {INVOICE_ACCENTS[accent][0]}; }}" in css


def test_classic_stays_black_and_white_for_design_colour():
    css = _style_block(_html(_design("classic", "maroon", serials={"colour": "design"}, item_name={"colour": "black"})))
    assert ".lines .sub.serials { color: #000000; }" in css
    assert ".lines td.item > b { color: #000000; }" in css
    assert "#9f1239" not in css


def test_several_choices_combine_in_one_rule_per_part():
    css = _style_block(_html(_design(
        "modern",
        description={"bold": True, "italic": True, "underline": True, "colour": "blue", "size": "same"},
        serials={"bold": True, "colour": "red"},
    )))
    assert (".items .sub.desc { font-weight: 700; font-style: italic; text-decoration: underline; "
            "color: #1d4ed8; font-size: 9px; line-height: 13px; }") in css
    assert ".items .sub.serials { font-weight: 700; color: #b91c1c; }" in css


def test_the_whole_part_is_styled_including_the_imei_prefix():
    # Naina's mockups style the whole serials line, so "IMEI/SN:" goes red with the numbers.
    html = _html(_design("modern", serials={"bold": True, "colour": "red"}))
    assert '<span class="sub serials">IMEI/SN: <span class="sn">861234567890123</span>' in html


def test_only_preset_colours_reach_the_css():
    rules = text_styles_css(
        resolve_text_styles({"serials": {"colour": "red; } body { display: none"}}), CLASSIC_TEXT_TARGETS
    )
    assert rules == []


# ---------------------------------------------------------------------------
# Font for the whole bill
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("name", ["modern", "classic"])
def test_serif_sets_the_whole_bill_and_the_page_footer(name):
    css = _style_block(_html(_design(name, font="serif")))
    assert f"body {{ font-family: {SERIF_FONT}; }}" in css
    assert f"font-family: {SERIF_FONT}; font-size: 7.5pt;" in css  # the "Page n of N" footer
    assert SERIF_FONT.startswith("'Noto Serif', 'Noto Serif Devanagari', 'Noto Sans Devanagari'")


def _pdf_fonts(pdf: bytes) -> set[str]:
    pypdf = pytest.importorskip("pypdf")
    fonts = set()
    for page in pypdf.PdfReader(BytesIO(pdf)).pages:
        for font in (page["/Resources"].get("/Font") or {}).values():
            fonts.add(str(font.get_object()["/BaseFont"]).split("+")[-1])
    return fonts


def _has_font(family: str) -> bool:
    if not shutil.which("fc-match"):
        return False
    found = subprocess.run(["fc-match", "--format=%{family}", family], capture_output=True, text=True).stdout
    return family in found


@pytest.mark.parametrize("name", ["modern", "classic"])
def test_the_pdf_embeds_noto_serif_with_rupee_and_hindi(name):
    if not (_has_font("Noto Serif") and _has_font("Noto Serif Devanagari")):
        pytest.skip("install fonts-noto-core to check the serif PDF font")
    invoice, products, serials = _sample()
    products[2].name = "Basmati Chawal चावल"
    html = _build_invoice_html(invoice, products, _accounts(), serials=serials, design=_design(name, font="serif"))
    pdf = pdf_paper.render_pdf(html, "a4")
    fonts = _pdf_fonts(pdf)
    # WeasyPrint names them "Noto-Serif", "Noto-Serif-Bold", "Noto-Serif-Devanagari-Bold", …
    assert "Noto-Serif" in fonts and "Noto-Serif-Bold" in fonts, fonts
    assert any(f.startswith("Noto-Serif-Devanagari") for f in fonts), fonts
    assert not any(f.startswith("Noto-Sans") for f in fonts), fonts
    pypdf = pytest.importorskip("pypdf")
    text = "\n".join(p.extract_text() for p in pypdf.PdfReader(BytesIO(pdf)).pages)
    assert "₹" in text and "चावल" in text

    sans = _pdf_fonts(pdf_paper.render_pdf(_html(InvoiceDesign(name)), "a4"))
    # Which sans face wins depends on fontconfig (Liberation Sans on the GitHub runner), so only rule out serif.
    assert not any(f.startswith("Noto-Serif") for f in sans), sans


# ---------------------------------------------------------------------------
# Layout: the widest choices still fit (Noto Serif and bold are wider)
# ---------------------------------------------------------------------------

WIDEST = dict(
    font="serif",
    item_name={"bold": True, "italic": True},
    description={"bold": True, "underline": True, "size": "same"},
    serials={"bold": True, "italic": True},
)
LAYOUT_CASES = [
    pytest.param("modern", {}, id="modern"),
    pytest.param("modern", {"interstate": True}, id="modern-igst"),
    pytest.param("modern", {"crore": True}, id="modern-crore"),
    pytest.param("modern", {"imeis": 12}, id="modern-12-imei"),
    pytest.param("classic", {}, id="classic"),
    pytest.param("classic", {"interstate": True}, id="classic-igst"),
    pytest.param("classic", {"crore": True}, id="classic-crore"),
    pytest.param("classic", {"crore": True, "interstate": True}, id="classic-igst-crore"),
    pytest.param("classic", {"imeis": 12}, id="classic-12-imei"),
]


@pytest.mark.parametrize("name,kw", LAYOUT_CASES)
def test_the_widest_styles_still_fit_the_layout(name, kw):
    invoice, products, serials = _sample(**kw)
    html = _build_invoice_html(invoice, products, _accounts(), serials=serials, design=_design(name, **WIDEST))
    document = weasyprint.HTML(string=html, url_fetcher=pdf_paper.safe_url_fetcher).render()
    assert _overflows(document) == []
    rows = list(_item_rows(document))
    assert len(rows) == 5
    item_texts = []
    for cells in rows:
        name_line = _lines(cells[1])[0]
        item_texts += [_line_text(line) for line in _lines(cells[1])]
        for cell in cells[2:]:
            lines = _lines(cell)
            # Number cells stay on one line, inside their column, level with the item name.
            assert len(lines) <= 1, f"wrapped: {[_line_text(line) for line in lines]}"
            right = cell.content_box_x() + cell.width
            for line in lines:
                assert abs(line.position_y - name_line.position_y) <= 0.5
                for text in (b for b in _walk(line) if getattr(b, "text", None)):
                    assert text.position_x + text.width <= right + 0.5, f"{text.text!r} spills out of its column"
    for number in [n for nums in serials.values() for n in nums]:
        assert any(number in text for text in item_texts), f"{number} broken across lines"


@pytest.mark.parametrize("name", ["modern", "classic"])
def test_the_page_footer_still_names_the_bill_in_serif(name):
    pypdf = pytest.importorskip("pypdf")
    pdf = _sample_bill(_design(name, **WIDEST))
    pages = pypdf.PdfReader(BytesIO(pdf)).pages
    assert [line.strip() for p in pages for line in p.extract_text().splitlines() if " · Page " in line] == [
        f"INV-2026-014 · Page {n} of {len(pages)}" for n in range(1, len(pages) + 1)
    ]


def test_resolve_design_takes_styles_as_stored_or_resolved():
    raw = {"serials": {"bold": True}}
    assert resolve_design("modern", "blue", "left", raw).text_styles == resolve_text_styles(raw)
    assert resolve_design("modern", "blue", "left", resolve_text_styles(raw)) == resolve_design("modern", "blue", "left", raw)
    assert text_style_targets("#123456").design_colour == "#123456"
