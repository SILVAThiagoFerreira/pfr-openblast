import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from .io import read_table
from .models import SourceFiles

SIGNATURE_TIME_ENTRY = "entrada"
SIGNATURE_TIME_MANUAL = "manual"
SIGNATURE_TIME_MISSING = "nao-informado"


@dataclass(frozen=True)
class SignatureTime:
    """Tempo de detonação do furo de assinatura (SPEC.md, "Furo de assinatura").

    state: "entrada" (tempo válido do Config Final), "manual" (business.signature_hole_time_ms) ou
    "nao-informado" (sem tempo válido: o furo fica fora da sequência de imputação e a célula recebe o rótulo).
    """

    state: str
    value: int | None = None
    label: str | None = None

    def description(self) -> str:
        if self.state == SIGNATURE_TIME_ENTRY:
            return "entrada"
        if self.state == SIGNATURE_TIME_MANUAL:
            return f"manual ({self.value} ms)"
        return str(self.label)


def parse_signature_hole_id(value) -> int | None:
    """`business.signature_hole_id`: vazio ou nulo = sem furo de assinatura; senão, o Number do furo (somente dígitos)."""
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if not re.fullmatch(r"\d+", text):
        raise ValueError(
            "O ID do furo de assinatura deve ser o número do furo, como aparece no Config Final (ex.: 245). "
            f"Valor configurado: \"{text}\"."
        )
    return int(text)


def validate_signature_hole(merged: pd.DataFrame, cfg: dict) -> pd.Series:
    """Máscara booleana (mesmo índice de `merged`) marcando o furo de assinatura. Regras em SPEC.md ("Furo de assinatura").

    Bloqueia com mensagem explícita: ID inválido, ID ausente do plano e ID repetido. O tempo de detonação do
    furo não bloqueia: ver `resolve_signature_time`.
    """
    hole_id = parse_signature_hole_id(cfg.get("business", {}).get("signature_hole_id"))
    mask = pd.Series(False, index=merged.index, dtype=bool)
    if hole_id is None:
        return mask

    numbers = pd.to_numeric(merged["Number"], errors="coerce")
    positions = [position for position, value in enumerate(numbers.tolist()) if value == hole_id]
    if not positions:
        raise ValueError(
            f"O furo de assinatura {hole_id} não foi encontrado no plano realizado (Config Final). "
            "Confira o ID; um furo marcado como eliminated só entra no plano quando business.include_eliminated está ativo."
        )
    if len(positions) > 1:
        raise ValueError(f"O ID do furo de assinatura {hole_id} aparece mais de uma vez no Config Final.")

    position = positions[0]
    mask.iloc[position] = True
    return mask


def parse_signature_time_ms(value) -> int | None:
    """`business.signature_hole_time_ms`: vazio ou nulo = não informado; senão, inteiro ≥ 0 em milissegundos.

    Texto, decimal (inclusive 1500.0) e negativo são recusados com mensagem explícita.
    """
    if value is None:
        return None
    if isinstance(value, str) and not value.strip():
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(
            "business.signature_hole_time_ms deve ser um inteiro em milissegundos (ex.: 1500) ou ficar vazio. "
            f"Valor configurado: {value!r}."
        )
    if value < 0:
        raise ValueError(f"business.signature_hole_time_ms não pode ser negativo. Valor configurado: {value}.")
    return value


def resolve_signature_time(merged: pd.DataFrame, cfg: dict, signature_mask: pd.Series) -> SignatureTime | None:
    """Estado do tempo do furo de assinatura; None quando não há furo de assinatura. Regras em SPEC.md ("Furo de assinatura").

    1. Tempo válido na entrada (não negativo e não repetido de um furo anterior; arredondado para inteiro): "entrada".
    2. Senão, tempo manual `business.signature_hole_time_ms`: "manual". Manual repetido de um furo anterior é erro.
    3. Senão, "nao-informado": o furo fica fora da sequência de imputação e recebe `business.signature_hole_time_missing_label`.

    O formato do tempo manual é conferido sempre que o campo estiver preenchido (erro de configuração não é escondido).
    """
    manual = parse_signature_time_ms(cfg.get("business", {}).get("signature_hole_time_ms"))
    if not bool(signature_mask.any()):
        return None

    position = int(np.flatnonzero(signature_mask.to_numpy())[0])
    hole_id = signature_hole_number(merged, signature_mask)
    times = pd.to_numeric(merged["DetonatingTime"], errors="coerce") if "DetonatingTime" in merged.columns else pd.Series(float("nan"), index=merged.index)
    # Mesmo tratamento de formato dos demais furos: arredondamento para inteiro; negativo ou vazio é ausência.
    normalized = times.round(0).where(times >= 0)
    earlier = normalized.iloc[:position]

    entry = normalized.iloc[position]
    if not pd.isna(entry) and not bool((earlier == entry).any()):
        return SignatureTime(SIGNATURE_TIME_ENTRY, value=int(entry))

    if manual is not None:
        if bool((earlier == manual).any()):
            raise ValueError(
                f"O tempo manual do furo de assinatura {hole_id} ({manual} ms, business.signature_hole_time_ms) "
                "repete o tempo de um furo anterior. Informe outro tempo ou deixe o campo vazio."
            )
        return SignatureTime(SIGNATURE_TIME_MANUAL, value=manual)

    return SignatureTime(SIGNATURE_TIME_MISSING, label=signature_time_missing_label(cfg))


def signature_time_missing_label(cfg: dict) -> str:
    """Rótulo da célula do tempo do furo de assinatura sem tempo válido (`business.signature_hole_time_missing_label`)."""
    label = cfg.get("business", {}).get("signature_hole_time_missing_label")
    if not isinstance(label, str) or not label.strip():
        raise ValueError("business.signature_hole_time_missing_label deve ser um texto não vazio em config.yaml.")
    return label


def charge_by_delay(data: pd.DataFrame, time_missing: pd.Series | None = None) -> pd.Series:
    """Soma das cargas realizadas por tempo de detonação. Furos com o tempo "não informado" ficam de fora (não têm delay)."""
    rows = data
    if time_missing is not None:
        rows = data.loc[~time_missing.reindex(data.index, fill_value=False).astype(bool).to_numpy()]
    delays = pd.to_numeric(rows["tempo detonacao (ms)"], errors="coerce")
    charges = pd.to_numeric(rows["cargas realizadas"], errors="coerce")
    return charges.groupby(delays.to_numpy()).sum()


def signature_hole_number(merged: pd.DataFrame, signature_mask: pd.Series) -> int | None:
    """Id (Number) do furo de assinatura já validado pela máscara; None quando não há furo de assinatura.

    A máscara vem de validate_signature_hole, que garante exatamente um furo marcado com o ID configurado.
    """
    if not bool(signature_mask.any()):
        return None
    numbers = pd.to_numeric(merged.loc[signature_mask, "Number"], errors="coerce")
    return int(numbers.iloc[0])


def validate_columns(df, required: list[str], label: str) -> list[str]:
    missing = [col for col in required if col not in df.columns]
    return [f"{label} faltando colunas: {', '.join(missing)}"] if missing else []


def check_design_columns(design, required: list[str], label: str) -> list[str]:
    """Plano de Perfuração sem colunas de cota não bloqueia: vira aviso e a cota não é lida dessa planilha."""
    missing = [col for col in required if col not in design.columns]
    if not missing:
        return []
    return [f"{label}: colunas {', '.join(missing)} não encontradas; a cota (Z) não foi lida desta planilha."]


def validate_sources(sources: SourceFiles, cfg: dict) -> None:
    errors: list[str] = []
    validation = cfg["validation"]

    for label, path in (("project", sources.project), ("final", sources.final)):
        if not path.exists():
            errors.append(f"Arquivo nao encontrado: {path.name}")

    if sources.project.exists():
        errors.extend(validate_columns(read_table(sources.project), validation["required_project_columns"], sources.project.name))
    if sources.final.exists():
        errors.extend(validate_columns(read_table(sources.final), validation["required_final_columns"], sources.final.name))

    if errors:
        raise ValueError("\n".join(errors))


def validate_output(
    data: pd.DataFrame,
    input_charges: pd.Series,
    cfg: dict,
    signature_time_missing: pd.Series | None = None,
) -> None:
    """Checagens da saída. `signature_time_missing` marca somente a linha do furo de assinatura sem tempo válido:
    nessa linha, e só nela, o rótulo "não informado" é aceito no lugar do tempo. Os demais furos seguem bloqueando."""
    errors: list[str] = []
    validation = cfg.get("validation", {})
    charge_amplification_tolerance = float(validation.get("charge_amplification_tolerance", 0.02))
    total_deviation_tolerance = float(validation.get("total_deviation_tolerance", 0.02))
    max_charge_per_delay_kg = validation.get("max_charge_per_delay_kg")

    time_raw = data["tempo detonacao (ms)"]
    if signature_time_missing is None:
        missing = pd.Series(False, index=data.index)
    else:
        missing = signature_time_missing.reindex(data.index, fill_value=False).astype(bool)
    label = signature_time_missing_label(cfg) if bool(missing.any()) else None
    is_label = time_raw.map(lambda value: label is not None and isinstance(value, str) and value == label).astype(bool)
    if bool((missing & ~is_label).any()):
        errors.append("Furo de assinatura sem tempo válido sem o rótulo de tempo não informado na saída.")
    if bool((is_label & ~missing).any()):
        errors.append(
            f"O rótulo \"{label}\" só é aceito no tempo do furo de assinatura sem tempo válido; "
            "em outro furo, o tempo de detonacao precisa ser um número."
        )

    timing = pd.to_numeric(time_raw[~missing], errors="coerce")
    if timing.isna().any():
        errors.append("Tempo de detonacao ausente ou invalido em um ou mais furos.")
    if (timing < 0).any():
        errors.append("Tempo de detonacao negativo encontrado na saida.")
    if timing.dropna().duplicated().any():
        errors.append("Tempos de detonacao repetidos encontrados na saida; cada furo deve ter um tempo unico.")

    realized = pd.to_numeric(data["cargas realizadas"], errors="coerce")
    input_valid = pd.to_numeric(input_charges, errors="coerce").dropna()

    if not input_valid.empty:
        max_input_charge = float(input_valid.max())
        max_realized_charge = float(realized.max())
        if max_input_charge > 0:
            amplification = (max_realized_charge - max_input_charge) / max_input_charge
            if amplification > charge_amplification_tolerance:
                errors.append(
                    f"Carga realizada maxima ({max_realized_charge:.2f} kg) excede "
                    f"a carga prevista maxima ({max_input_charge:.2f} kg) em {amplification:.1%}. "
                    f"Tolerancia: {charge_amplification_tolerance:.0%}"
                )

        input_total = float(input_valid.sum())
        realized_total = float(realized.sum())
        enforce_total = cfg.get("business", {}).get("enforce_charge_total_target", False)
        if not enforce_total and input_total > 0:
            deviation = abs(realized_total - input_total) / input_total
            if deviation > total_deviation_tolerance:
                errors.append(
                    f"Carga total realizada ({realized_total:.2f} kg) difere do total "
                    f"previsto ({input_total:.2f} kg) em {deviation:.1%}. "
                    f"Tolerancia: {total_deviation_tolerance:.0%}"
                )

        if max_charge_per_delay_kg is not None:
            delay_groups = charge_by_delay(data, missing)
            max_delay_charge = float(delay_groups.max())
            if max_delay_charge > float(max_charge_per_delay_kg):
                max_delay_ms = float(delay_groups.idxmax())
                errors.append(
                    f"Carga maxima por espera ({max_delay_charge:.2f} kg no delay {max_delay_ms:.0f} ms) "
                    f"excede o limite configurado ({max_charge_per_delay_kg} kg)."
                )

    if errors:
        raise ValueError("\n".join(errors))
