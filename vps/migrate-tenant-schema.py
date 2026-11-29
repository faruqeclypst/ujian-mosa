#!/usr/bin/env python3
import sqlite3
import json
import glob
import os

def _ensure_collection_fields(cur, conn, db_path, table_name, field_defs):
    """Ensure SQL columns and PocketBase _collections.fields metadata exist for a table."""
    cur.execute(f"PRAGMA table_info({table_name})")
    existing_cols = {r[1] for r in cur.fetchall()}
    for fd in field_defs:
        col = fd["name"]
        if col not in existing_cols:
            col_sql = (
                f"ALTER TABLE {table_name} ADD COLUMN {col} BOOLEAN DEFAULT 0"
                if fd.get("type") == "bool"
                else f"ALTER TABLE {table_name} ADD COLUMN {col} TEXT DEFAULT ''"
            )
            try:
                cur.execute(col_sql)
                print(f"[+] Added column {col} to {table_name} table in {db_path}")
            except Exception:
                pass

    cur.execute("SELECT id, fields FROM _collections WHERE name=?", (table_name,))
    row = cur.fetchone()
    if not row:
        return
    _, fields_json = row
    fields = json.loads(fields_json) if fields_json else []
    existing_names = {f.get("name") for f in fields}
    modified = False
    for fd in field_defs:
        name = fd["name"]
        if name in existing_names:
            continue
        if fd.get("type") == "bool":
            fields.append({
                "hidden": False,
                "id": f"bool_{name}",
                "name": name,
                "presentable": False,
                "required": False,
                "system": False,
                "type": "bool",
            })
        else:
            fields.append({
                "autogeneratePattern": "",
                "hidden": False,
                "id": f"text_{name}",
                "max": fd.get("max", 0),
                "min": 0,
                "name": name,
                "pattern": "",
                "presentable": False,
                "required": False,
                "system": False,
                "type": "text",
            })
        existing_names.add(name)
        modified = True
        print(f"[+] Appended {name} to _collections.fields ({table_name}) in {db_path}")

    if modified:
        cur.execute("UPDATE _collections SET fields=? WHERE name=?", (json.dumps(fields), table_name))
        conn.commit()
        print(f"[OK] Successfully updated _collections for {table_name} in {db_path}")


def fix_db(db_path):
    if not os.path.exists(db_path):
        return False

    try:
        conn = sqlite3.connect(db_path)
        cur = conn.cursor()

        # 1. Pastikan kolom & _collections.fields untuk users dan students
        _ensure_collection_fields(cur, conn, db_path, "users", [
            {"name": "google_id", "max": 0},
            {"name": "google_email", "max": 0},
            {"name": "avatar_url", "max": 3000000},
        ])

        _ensure_collection_fields(cur, conn, db_path, "students", [
            {"name": "examUsername", "max": 100},
            {"name": "examPassword", "max": 100},
        ])
        try:
            cur.execute("CREATE INDEX IF NOT EXISTS idx_students_examUsername ON students(examUsername)")
        except Exception:
            pass

        # 2. Pastikan field periode & agenda terstruktur di exam_rooms, exams, dan settings
        _ensure_collection_fields(cur, conn, db_path, "exam_rooms", [
            {"name": "group_name", "max": 150},
            {"name": "academic_year", "max": 30},
            {"name": "semester", "max": 20},
        ])

        _ensure_collection_fields(cur, conn, db_path, "exams", [
            {"name": "group_name", "max": 150},
            {"name": "academic_year", "max": 30},
            {"name": "semester", "max": 20},
            {"name": "is_mgmp_shared", "type": "bool"},
        ])

        _ensure_collection_fields(cur, conn, db_path, "settings", [
            {"name": "active_academic_year", "max": 30},
            {"name": "active_semester", "max": 20},
            {"name": "academic_years", "max": 2000},
            {"name": "exam_groups", "max": 2000},
        ])

        # 5. Update koleksi questions field select types
        cur.execute("SELECT id, fields FROM _collections WHERE name='questions'")
        q_row = cur.fetchone()
        if q_row:
            q_col_id, q_fields_json = q_row
            q_fields = json.loads(q_fields_json) if q_fields_json else []
            q_mod = False
            target_types = [
                "multiple_choice", "complex_choice", "true_false", "matching", 
                "short_answer", "essay", "sequence", "drag_drop", 
                "klasifikasi", "hotspot", "isian_rumpang", "matriks"
            ]
            for f in q_fields:
                if f.get("name") == "field" and f.get("type") == "select":
                    cur_vals = f.get("values", [])
                    for tt in target_types:
                        if tt not in cur_vals:
                            cur_vals.append(tt)
                            q_mod = True
                    f["values"] = cur_vals
            if q_mod:
                cur.execute("UPDATE _collections SET fields=? WHERE name='questions'", (json.dumps(q_fields),))
                conn.commit()
                print(f"[OK] Successfully updated question field types in {db_path}")

        # 6. Update koleksi exam_rooms rules
        cur.execute("SELECT listRule, viewRule, createRule, updateRule, deleteRule FROM _collections WHERE name='exam_rooms'")
        er_row = cur.fetchone()
        if er_row:
            target_er_list = '(@request.auth.role = "admin") || (@request.auth.role = "teacher" && (examId.teacherId = @request.auth.teacherId || examId.teacherId = @request.auth.id || examId.is_mgmp_shared = true)) || (@request.auth.id != "" && @request.auth.role = "") || (@request.auth.collectionName = "students")'
            target_er_view = '(@request.auth.role = "admin") || (@request.auth.role = "teacher" && (examId.teacherId = @request.auth.teacherId || examId.teacherId = @request.auth.id || examId.is_mgmp_shared = true)) || (@request.auth.id != "" && @request.auth.role = "") || (@request.auth.collectionName = "students")'
            target_er_create = '(@request.auth.role = "admin") || (@request.auth.role = "teacher")'
            target_er_update = '(@request.auth.role = "admin") || (@request.auth.role = "teacher" && (examId.teacherId = @request.auth.teacherId || examId.teacherId = @request.auth.id || examId.is_mgmp_shared = true))'
            target_er_delete = '(@request.auth.role = "admin") || (@request.auth.role = "teacher" && (examId.teacherId = @request.auth.teacherId || examId.teacherId = @request.auth.id || examId.is_mgmp_shared = true))'

            cur.execute("""
                UPDATE _collections 
                SET listRule = ?, viewRule = ?, createRule = ?, updateRule = ?, deleteRule = ?
                WHERE name = 'exam_rooms'
            """, (target_er_list, target_er_view, target_er_create, target_er_update, target_er_delete))
            conn.commit()
            print(f"[OK] Successfully updated _collections for exam_rooms in {db_path}")

        conn.close()
        return True
    except Exception as e:
        print(f"[-] Error migrating {db_path}: {e}")
        return False

if __name__ == "__main__":
    targets = [
        "/opt/pocketbase/schools/template/pb_data/data.db",
    ]
    for p in glob.glob("/opt/pocketbase/schools/*/pb_data/data.db"):
        if p not in targets:
            targets.append(p)

    for t in targets:
        fix_db(t)
