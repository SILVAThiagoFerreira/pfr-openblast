from __future__ import annotations

import logging
import sys
from datetime import datetime
from pathlib import Path

import pandas as pd

from .config import load_config, normalize_config
from .discovery import discover_sources
from .elevation import resolve_elevations
from .export import export_workbook
from .io import backup_inputs, read_design_table
from .models import RunResult
from .processing import build_output_frame, build_summary, extract_blast_datetime, extract_plan_id, load_final_frame, load_project_frame, merge_frames
from .validation import SIGNATURE_TIME_MISSING, charge_by_delay, check_design_columns, signature_hole_number, validate_output, validate_signature_hole, validate_sources


def configure_logging(cfg: dict) -> logging.Logger:
    log_root = cfg["paths"]["log_root"]
    log_root.mkdir(parents=True, exist_ok=True)
    log_file = log_root / cfg["logging"]["file_template"].format(date=datetime.now().strftime("%Y%m%d"))
    handlers = [logging.FileHandler(log_file, encoding="utf-8")]
    if cfg["logging"].get("console", True):
        handlers.append(logging.StreamHandler(sys.stdout))
    logging.basicConfig(
        level=getattr(logging, cfg["logging"].get("level", "INFO").upper(), logging.INFO),
        format="%(asctime)s [%(levelname)s] %(message)s",
        handlers=handlers,
    )
    return logging.getLogger("pfr")


def run(
    config_path: Path,
    timezone_offset_hours: float | str | None = None,
    *,
    timezone_offset: float | str | None = None,
) -> RunResult:
    if timezone_offset is not None:
        if timezone_offset_hours not in (None, 0, 0.0, "", "0", "+0", "-0"):
            raise ValueError("Informe apenas um parâmetro de deslocamento de fuso.")
        timezone_offset_hours = timezone_offset

    root = Path(__file__).resolve().parents[2]
    raw = load_config(config_path)
    cfg = normalize_config(raw, root)
    logger = configure_logging(cfg)

    cfg["paths"]["output_root"].mkdir(parents=True, exist_ok=True)
    cfg["paths"]["backup_root"].mkdir(parents=True, exist_ok=True)

    sources = discover_sources(cfg)
    validate_sources(sources, cfg)
    backup_inputs([sources.project, sources.final, sources.plan_pdf, sources.design, *sources.histo_files], cfg["paths"]["backup_root"])

    plan_id = extract_plan_id(sources.plan_pdf, sources.histo_files, cfg, sources)
    if timezone_offset_hours is None:
        timezone_offset_hours = cfg["business"].get(
            "histo_timezone_offset_hours",
            cfg["business"].get("histo_timezone_offset", 0),
        )
    blast_date, blast_time = extract_blast_datetime(
        sources.histo_files,
        plan_id,
        allow_unmatched_plan_fallback=cfg["business"].get("allow_unmatched_plan_fire_fallback", False),
        timezone_offset_hours=timezone_offset_hours,
    )
    if timezone_offset_hours not in (None, 0, 0.0, "", "0", "+0", "-0"):
        logger.info("Deslocamento aplicado ao horário do HISTO: %s", timezone_offset_hours)

    project = load_project_frame(sources.project)
    final = load_final_frame(sources.final)
    merged = merge_frames(project, final, cfg)
    signature_mask = validate_signature_hole(merged, cfg)
    summary_hole_number = signature_hole_number(merged, signature_mask)
    design = None
    design_warnings: list[str] = []
    if sources.design:
        design_table = read_design_table(sources.design, cfg["business"]["elevation_design_sheet_pattern"])
        design_warnings = check_design_columns(design_table, cfg["validation"]["required_design_columns"], sources.design.name)
        design = None if design_warnings else design_table
    merged, elevation_warnings = resolve_elevations(merged, design, cfg, preserved=signature_mask)
    for message in [*design_warnings, *elevation_warnings]:
        logger.warning("Cota (Z): %s", message)
    data = build_output_frame(merged, plan_id, blast_date, blast_time, cfg, signature_mask=signature_mask)
    if bool(cfg["business"].get("include_eliminated", True)) and len(data) != len(final):
        raise ValueError(
            "A quantidade de furos exportados divergiu do Config Final: "
            f"{len(data)} de {len(final)}."
        )
    # Só a linha do furo de assinatura sem tempo válido aceita o rótulo "não informado" (SPEC.md, "Furo de assinatura").
    time_missing = signature_mask if merged.attrs.get("signature_time_state") == SIGNATURE_TIME_MISSING else pd.Series(False, index=merged.index)
    validate_output(data, merged["r_explosive"], cfg, signature_time_missing=time_missing)
    logger.info(
        "Furos: Config Final=%s | exportados=%s | eliminated mantidos=%s | eliminated excluidos=%s",
        len(final),
        len(data),
        merged.attrs.get("included_eliminated_count", 0),
        merged.attrs.get("excluded_eliminated_count", 0),
    )
    if merged.attrs.get("imputed_detonating_time_count", 0):
        logger.info("Tempo detonacao imputado em %s furos", merged.attrs["imputed_detonating_time_count"])
    if merged.attrs.get("stemming_variation_count", 0):
        logger.info("Variação de tampao aplicada em %s furos", merged.attrs["stemming_variation_count"])
    if merged.attrs.get("charge_total_adjusted", False):
        logger.info("Carga total ajustada para %s kg preservando os extremos", cfg["business"].get("charge_total_target_kg"))
    for note in merged.attrs.get("charge_notes", []):
        logger.info("Carga: %s", note)
    if merged.attrs.get("signature_hole_count", 0):
        logger.info(
            "Furo de assinatura %s: carga e tampao sem ajustes automaticos (redistribuicao, carga-alvo e variacao); "
            "conversoes, arredondamentos, tempo e cota seguem a regra normal",
            cfg["business"].get("signature_hole_id"),
        )
    if summary_hole_number is not None:
        logger.info(
            "Furo de assinatura %s: tempo de detonacao = %s",
            summary_hole_number,
            merged.attrs.get("signature_time_description"),
        )
        if merged.attrs.get("signature_time_state") == SIGNATURE_TIME_MISSING:
            logger.warning(
                "Furo de assinatura %s: sem tempo de detonação válido na entrada; a célula do tempo saiu como \"%s\". "
                "Informe o tempo manualmente (business.signature_hole_time_ms) e gere novamente, se quiser o tempo no Excel.",
                summary_hole_number,
                merged.attrs.get("signature_time_label"),
            )
    summary = build_summary(
        plan_id,
        blast_date,
        blast_time,
        signature_hole_id=summary_hole_number,
        signature_column_name=cfg["business"]["summary_signature_column_name"] if summary_hole_number is not None else None,
    )

    output_name = cfg["business"]["output_name_template"].format(plan_id=plan_id)
    output_path = cfg["paths"]["output_root"] / output_name
    if output_path.exists():
        output_path = cfg["paths"]["output_root"] / f"{output_path.stem}_{datetime.now().strftime('%H%M%S')}{output_path.suffix}"
    export_workbook(output_path, data, summary, cfg)

    total_emulsion = float(pd.to_numeric(data["cargas realizadas"], errors="coerce").sum())
    delay_groups = charge_by_delay(data, time_missing)
    max_charge_per_delay = float(delay_groups.max())
    max_charge_delay_ms = float(delay_groups.idxmax())

    logger.info("Plano gerado: %s", output_path)
    logger.info("Total emulsao: %.2f kg | Carga max por espera: %.2f kg (delay %.0f ms)", total_emulsion, max_charge_per_delay, max_charge_delay_ms)
    return RunResult(
        output_path=output_path, plan_id=plan_id, blast_date=blast_date, blast_time=blast_time, rows=len(data),
        total_emulsion_kg=total_emulsion, max_charge_per_delay_kg=max_charge_per_delay, max_charge_delay_ms=max_charge_delay_ms,
    )
