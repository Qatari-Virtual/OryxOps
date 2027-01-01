"""VIP Briefing Dossier PDF Generator.

Reuses the existing `reportlab` installation and brand palette from `pdf_service.py`.
"""

from __future__ import annotations

import io
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.models.vip_models import VipAssignment
from app.services.pdf_service import (
    BG_CARD,
    BG_HEADER_ROW,
    BORDER_GRAY,
    DARK_TEXT,
    MAROON,
    MUTED_TEXT,
    WHITE,
)

VIP_GOLD = colors.HexColor("#C5A059")


def build_vip_briefing_pdf_bytes(assignment: VipAssignment) -> bytes:
    """Render an official Qatar Amiri / Executive Trip Dossier PDF as bytes."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=letter,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"VIP Briefing — {assignment.flight_number}",
    )

    base = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "VipTitle",
        parent=base["Heading1"],
        fontSize=18,
        textColor=WHITE,
        leading=22,
    )
    subtitle_style = ParagraphStyle(
        "VipSubtitle",
        parent=base["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#F3E8EC"),
        leading=12,
    )
    heading_style = ParagraphStyle(
        "VipHeading",
        parent=base["Heading2"],
        fontSize=11,
        textColor=MAROON,
        spaceBefore=10,
        spaceAfter=4,
    )
    body_style = ParagraphStyle(
        "VipBody",
        parent=base["Normal"],
        fontSize=9.5,
        textColor=DARK_TEXT,
        leading=13.5,
    )
    muted_style = ParagraphStyle(
        "VipMuted",
        parent=base["Normal"],
        fontSize=8.5,
        textColor=MUTED_TEXT,
        leading=11.5,
    )

    division = assignment.contract.division if assignment.contract else "AMIRI"
    division_label = "Qatar Amiri Flight" if division == "AMIRI" else "Qatar Executive"
    mission_title = assignment.contract.title if assignment.contract else assignment.flight_number
    tail_reg = assignment.fleet.registration if assignment.fleet else "VIRTUAL FREE MODE"
    multiplier = float(assignment.contract.multiplier) if assignment.contract else 1.5
    livery_hint = assignment.profile.if_livery_hint if assignment.profile else "Qatar VIP Livery"

    story = []

    # Header banner
    header = Table(
        [
            [
                Paragraph(f"{division_label} — Flight Briefing", title_style),
                Paragraph(
                    f"<b>{assignment.flight_number}</b><br/>{assignment.mode} MODE",
                    ParagraphStyle(
                        "VipRight",
                        parent=subtitle_style,
                        alignment=2,
                        fontSize=10,
                    ),
                ),
            ]
        ],
        colWidths=[5.2 * inch, 2.1 * inch],
    )
    header.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), MAROON),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 14),
                ("RIGHTPADDING", (0, 0), (-1, -1), 14),
                ("TOPPADDING", (0, 0), (-1, -1), 12),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 12),
                ("LINEBELOW", (0, 0), (-1, -1), 2.5, VIP_GOLD),
            ]
        )
    )
    story.append(header)
    story.append(Spacer(1, 12))

    # Mission summary grid
    story.append(Paragraph("Mission Details", heading_style))
    story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER_GRAY, spaceAfter=6))

    meta_rows = [
        ["Mission", mission_title, "Callsign", assignment.callsign_used],
        ["Aircraft", f"{assignment.type_icao} ({tail_reg})", "Livery", livery_hint],
        [
            "Distance / Legs",
            f"{assignment.total_nm:,} NM ({assignment.total_legs} leg(s))",
            "Multiplier",
            f"{multiplier:.1f}x",
        ],
        [
            "Deadline",
            assignment.deadline_at.strftime("%Y-%m-%d %H:%M UTC"),
            "Status",
            assignment.status,
        ],
    ]
    meta_table = Table(meta_rows, colWidths=[1.2 * inch, 2.55 * inch, 1.15 * inch, 2.4 * inch])
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), BG_CARD),
                ("BACKGROUND", (2, 0), (2, -1), BG_CARD),
                ("TEXTCOLOR", (0, 0), (0, -1), MUTED_TEXT),
                ("TEXTCOLOR", (2, 0), (2, -1), MUTED_TEXT),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER_GRAY),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 10))

    # Briefing dossier narrative
    if assignment.contract and assignment.contract.briefing_text:
        story.append(Paragraph("Dispatch Dossier", heading_style))
        story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER_GRAY, spaceAfter=6))
        story.append(Paragraph(assignment.contract.briefing_text, body_style))
        story.append(Spacer(1, 10))

    # Legs table
    story.append(Paragraph("Flight Plan Legs & VIP Parking Notes", heading_style))
    story.append(HRFlowable(width="100%", thickness=0.5, color=BORDER_GRAY, spaceAfter=6))

    leg_data = [["Leg", "Route", "Distance", "Type", "VIP Apron / Stand Note"]]
    for leg in sorted(assignment.legs, key=lambda x: x.leg_number):
        leg_data.append(
            [
                f"#{leg.leg_number}",
                f"{leg.origin_icao} -> {leg.destination_icao}",
                f"{leg.distance_nm:,} NM",
                "Fuel Stop" if leg.is_fuel_stop else "Mission",
                Paragraph(leg.fbo_stand_note or "Use VIP / FBO ramp only.", muted_style),
            ]
        )
    leg_table = Table(
        leg_data,
        colWidths=[0.5 * inch, 1.3 * inch, 0.9 * inch, 0.85 * inch, 3.75 * inch],
    )
    leg_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), BG_HEADER_ROW),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("TEXTCOLOR", (0, 0), (-1, 0), DARK_TEXT),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER_GRAY),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(leg_table)
    story.append(Spacer(1, 14))

    story.append(
        Paragraph(
            f"Generated by OryxOps VIP Dispatch on {datetime.utcnow().strftime('%Y-%m-%d %H:%M UTC')}. "
            "Always park at VIP/diplomatic aprons or private FBO ramps — never main passenger terminal gates.",
            muted_style,
        )
    )

    doc.build(story)
    return buf.getvalue()
