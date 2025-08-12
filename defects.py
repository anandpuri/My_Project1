from flask import Blueprint, request, jsonify, render_template, session
import os
import datetime
import json
import pandas as pd
import re

defects_bp = Blueprint('defects', __name__)

# Paths
DATA_DIR = "T:/AppData/defects_data"
PARTS_FILE = "T:/my_project/data/fg_parts.xlsx"
OPTIONS_FILE = os.path.join(DATA_DIR, "defect_options.json")
DETAILS_FILE = os.path.join(DATA_DIR, "defect.xlsx")
SUMMARY_FILE = os.path.join(DATA_DIR, "defect_summary.xlsx")

os.makedirs(DATA_DIR, exist_ok=True)


@defects_bp.route('/defects')
def defects_form():
    return render_template('defects.html')


@defects_bp.route('/api/fetch_part_details', methods=['GET', 'POST'])
def fetch_part_details():
    """
    Accepts:
      - GET: ?part_number=...
      - POST: JSON { "fg_part_number": "..." }
    Returns JSON:
      - { "success": True, "part_name": "..." }
      - or { "success": False, "message": "..." } with appropriate HTTP status
    """
    try:
        if request.method == 'GET':
            part_number = (request.args.get('part_number') or "").strip().upper()
        else:
            data = request.get_json(silent=True) or {}
            part_number = (data.get('fg_part_number') or data.get('part_number') or "").strip().upper()

        if not part_number:
            return jsonify({"success": False, "message": "Missing part number"}), 400

        # Validate basic pattern (3 letters + 9 digits)
        if not re.match(r'^[A-Z]{3}\d{9}$', part_number):
            return jsonify({"success": False, "message": "Invalid FG Part Number format"}), 400

        if not os.path.exists(PARTS_FILE):
            return jsonify({"success": False, "message": "Parts file not found on server"}), 500

        # Read Excel safely
        df = pd.read_excel(PARTS_FILE, dtype=str).fillna("")
        df.columns = [c.strip() for c in df.columns]

        # Try possible column name variants to be robust
        possible_num_cols = ['FG Part Number', 'FG Part No.', 'Part Number', 'Part No', 'FG Part No']
        num_col = None
        for c in possible_num_cols:
            if c in df.columns:
                num_col = c
                break

        possible_name_cols = ['FG Part Name', 'Part Name', 'FG Part']
        name_col = None
        for c in possible_name_cols:
            if c in df.columns:
                name_col = c
                break

        if num_col is None or name_col is None:
            return jsonify({
                "success": False,
                "message": f"Excel columns not found. Expected 'FG Part Number' & 'FG Part Name'. Found: {list(df.columns)}"
            }), 500

        # Normalize comparison column
        df[num_col] = df[num_col].astype(str).str.strip().str.upper()

        matched = df[df[num_col] == part_number]
        if not matched.empty:
            part_name = str(matched.iloc[0][name_col]).strip()
            return jsonify({"success": True, "part_name": part_name}), 200

        return jsonify({"success": False, "message": "Part not found"}), 404

    except Exception as e:
        return jsonify({"success": False, "message": f"Server error: {str(e)}"}), 500


@defects_bp.route('/api/save_new_part', methods=['POST'])
def save_new_part():
    """
    Expects JSON: { "fg_part_number": "...", "fg_part_name": "..." }
    Adds to fg_parts.xlsx (creates file if missing).
    """
    try:
        data = request.get_json(silent=True) or {}
        part_number = (data.get('fg_part_number') or "").strip().upper()
        part_name = (data.get('fg_part_name') or "").strip()

        if not part_number or not part_name:
            return jsonify({"success": False, "message": "Both part number and part name are required."}), 400

        # Validate format
        if not re.match(r'^[A-Z]{3}\d{9}$', part_number):
            return jsonify({"success": False, "message": "Invalid FG Part Number format."}), 400

        # Read existing or create new
        if os.path.exists(PARTS_FILE):
            df = pd.read_excel(PARTS_FILE, dtype=str).fillna("")
            df.columns = [c.strip() for c in df.columns]
        else:
            os.makedirs(os.path.dirname(PARTS_FILE), exist_ok=True)
            df = pd.DataFrame(columns=['FG Part Number', 'FG Part Name'])

        # Detect numeric column name in existing file
        possible_num_cols = ['FG Part Number', 'FG Part No.', 'Part Number', 'Part No', 'FG Part No']
        num_col = None
        for c in possible_num_cols:
            if c in df.columns:
                num_col = c
                break
        if num_col is None:
            num_col = 'FG Part Number'
            if num_col not in df.columns:
                df[num_col] = ""

        # Detect name column
        possible_name_cols = ['FG Part Name', 'Part Name', 'FG Part']
        name_col = None
        for c in possible_name_cols:
            if c in df.columns:
                name_col = c
                break
        if name_col is None:
            name_col = 'FG Part Name'
            if name_col not in df.columns:
                df[name_col] = ""

        # Normalize and check duplicate
        df[num_col] = df[num_col].astype(str).str.strip().str.upper()
        if (df[num_col] == part_number).any():
            return jsonify({"success": False, "message": "Part already exists."}), 409

        # Append and save standardized columns
        new_row = {num_col: part_number, name_col: part_name}
        df = pd.concat([df, pd.DataFrame([new_row])], ignore_index=True)

        out_df = pd.DataFrame({
            'FG Part Number': df[num_col].astype(str).str.strip(),
            'FG Part Name': df[name_col].astype(str).str.strip()
        })
        out_df.to_excel(PARTS_FILE, index=False)

        return jsonify({"success": True, "message": "Part saved successfully."}), 200

    except Exception as e:
        return jsonify({"success": False, "message": f"Server error: {str(e)}"}), 500


@defects_bp.route('/api/submit_defects', methods=['POST'])
def submit_defects():
    try:
        data = request.get_json(silent=True) or {}
        defects = data.get('defects', [])
        prod_qty = data.get('production_quantity') or data.get('production_qty') or data.get('prod_qty') or 0
        try:
            prod_qty = int(prod_qty)
        except Exception:
            prod_qty = 0

        if not isinstance(defects, list) or len(defects) == 0:
            return jsonify({"success": False, "message": "No defect data provided."}), 400

        # Save detail rows
        df_new = pd.DataFrame(defects)
        if os.path.exists(DETAILS_FILE):
            df_existing = pd.read_excel(DETAILS_FILE)
            df_all = pd.concat([df_existing, df_new], ignore_index=True)
        else:
            df_all = df_new

        df_all.to_excel(DETAILS_FILE, index=False)

        # Summary calculation
        total_rejection = sum(int(d.get('Defect Quantity', 1) or 1) if isinstance(d, dict) else 1 for d in defects) if defects else 0
        if total_rejection == 0:
            total_rejection = len(defects)

        ppm = round((total_rejection / prod_qty) * 1_000_000, 2) if prod_qty else 0
        rejection_pct = round((total_rejection / prod_qty) * 100, 2) if prod_qty else 0

        # Sr No for summary
        if os.path.exists(SUMMARY_FILE):
            df_summary = pd.read_excel(SUMMARY_FILE)
            next_sr = int(df_summary["Sr. No."].max()) + 1 if "Sr. No." in df_summary.columns else len(df_summary) + 1
        else:
            df_summary = pd.DataFrame()
            next_sr = 1

        summary_row = {
            "Sr. No.": next_sr,
            "Date": datetime.date.today().strftime("%Y-%m-%d"),
            "Part No": defects[0].get("FG Part No.") or defects[0].get("FG Part Number") or defects[0].get("part_number"),
            "Part Name": defects[0].get("Project") or defects[0].get("part_name") or defects[0].get("Project"),
            "Total Rejection": total_rejection,
            "Production Quantity": prod_qty,
            "PPM": ppm,
            "Rejection %": rejection_pct
        }

        if df_summary.empty:
            df_summary = pd.DataFrame([summary_row])
        else:
            df_summary = pd.concat([df_summary, pd.DataFrame([summary_row])], ignore_index=True)

        df_summary.to_excel(SUMMARY_FILE, index=False)

        return jsonify({"success": True, "message": "Defects submitted successfully."}), 200

    except Exception as e:
        return jsonify({"success": False, "message": f"Server error: {str(e)}"}), 500


@defects_bp.route('/api/load_options', methods=['GET'])
def load_options():
    try:
        if not os.path.exists(OPTIONS_FILE):
            default_options = {
                "defect_stage": [],
                "defect_description": [],
                "line": []
            }
            with open(OPTIONS_FILE, 'w') as f:
                json.dump(default_options, f)
            return jsonify(default_options)
        with open(OPTIONS_FILE, 'r') as f:
            return jsonify(json.load(f))
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500


@defects_bp.route('/api/save_option', methods=['POST'])
def save_option():
    try:
        data = request.get_json(silent=True) or {}
        field = data.get('field')
        value = data.get('value')

        if not field or not value:
            return jsonify({"success": False, "message": "Invalid data"}), 400

        if os.path.exists(OPTIONS_FILE):
            with open(OPTIONS_FILE, 'r') as f:
                options = json.load(f)
        else:
            options = {"defect_stage": [], "defect_description": [], "line": []}

        if value not in options.get(field, []):
            options[field].append(value)
            with open(OPTIONS_FILE, 'w') as f:
                json.dump(options, f)

        return jsonify({"success": True}), 200
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500
