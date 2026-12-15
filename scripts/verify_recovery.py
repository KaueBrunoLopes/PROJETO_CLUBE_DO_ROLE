"""Compara duas cópias SQLite quiescentes. Não altera os arquivos nem imprime registros."""
import argparse
import pathlib
import sqlite3
import sys


def ident(value):
    return '"' + value.replace('"', '""') + '"'


def tables(db, schema):
    return {row[0] for row in db.execute(
        f"SELECT name FROM {schema}.sqlite_master WHERE type='table'"
    ) if not row[0].startswith(("sqlite_", "_cf_"))}


def verify(reference, candidate):
    ref = pathlib.Path(reference).resolve(strict=True)
    dst = pathlib.Path(candidate).resolve(strict=True)
    if ref == dst:
        return ["A referência e o candidato devem ser arquivos distintos."]
    findings = []
    with sqlite3.connect(dst.as_uri() + "?mode=ro", uri=True) as db:
        db.execute("ATTACH DATABASE ? AS baseline", (ref.as_uri() + "?mode=ro",))
        db.execute("PRAGMA query_only=ON")
        for schema in ("main", "baseline"):
            if db.execute(f"PRAGMA {schema}.quick_check").fetchall() != [("ok",)]:
                findings.append(f"{schema}: integridade inválida")
            if db.execute(f"PRAGMA {schema}.foreign_key_check").fetchone():
                findings.append(f"{schema}: referências inconsistentes")
        expected, actual = tables(db, "baseline"), tables(db, "main")
        required = {"purchases", "purchase_payments", "entitlements", "redemptions", "audit_events"}
        if not required.issubset(expected & actual):
            findings.append("Tabelas essenciais ausentes.")
        for name in sorted(expected ^ actual):
            findings.append(f"{name}: tabela ausente em uma das cópias")
        for name in sorted(expected & actual):
            table = ident(name)
            left_info = db.execute(f"PRAGMA baseline.table_info({table})").fetchall()
            right_info = db.execute(f"PRAGMA main.table_info({table})").fetchall()
            if left_info != right_info:
                findings.append(f"{name}: esquema divergente")
                continue
            cols = ", ".join(ident(row[1]) for row in left_info)
            if not cols:
                findings.append(f"{name}: colunas ausentes")
                continue
            # Agrupar também a multiplicidade: EXCEPT simples perderia linhas iguais.
            left = f"SELECT {cols}, count(*) FROM baseline.{table} GROUP BY {cols}"
            right = f"SELECT {cols}, count(*) FROM main.{table} GROUP BY {cols}"
            missing = db.execute(f"SELECT count(*) FROM ({left} EXCEPT {right})").fetchone()[0]
            extra = db.execute(f"SELECT count(*) FROM ({right} EXCEPT {left})").fetchone()[0]
            if missing or extra:
                findings.append(f"{name}: grupos divergentes (referência={missing}, candidato={extra})")
    return findings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference")
    parser.add_argument("candidate")
    args = parser.parse_args()
    try:
        findings = verify(args.reference, args.candidate)
    except (OSError, sqlite3.Error):
        print("Comparação interrompida: arquivo ou banco inválido.", file=sys.stderr)
        return 2
    if findings:
        print("\n".join(findings), file=sys.stderr)
        print("BLOQUEADO: revisar divergências antes de reabrir.", file=sys.stderr)
        return 1
    print("OK: tabelas e linhas equivalentes; ainda requer conciliação externa e aprovação.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
