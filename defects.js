// static/js/defects.js
// Full client-side integration: uppercase FG part input, show add-part modal when not found,
// load/save dropdown options with manual entry support, minimal change to your logic.

let defectDetails = [];
let _options = { defect_stage: [], defect_description: [], line: [] };

// Utility: show/hide bootstrap modal (fallbacks included)
function _showModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    try {
        const m = new bootstrap.Modal(el);
        m.show();
    } catch (e) {
        // fallback to jQuery or direct style
        if (window.$ && $(el).modal) {
            $(el).modal('show');
        } else {
            el.style.display = 'block';
        }
    }
}
function _hideModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    try {
        const m = bootstrap.Modal.getInstance(el);
        if (m) m.hide();
        else el.style.display = 'none';
    } catch (e) {
        if (window.$ && $(el).modal) {
            $(el).modal('hide');
        } else {
            el.style.display = 'none';
        }
    }
}

// Populate datalists/selects from options
function populateOptions(options) {
    _options = options || _options;

    // helper to populate datalist or select
    const fields = [
        { key: 'defect_stage', elId: 'defect_stage', datalistId: 'defect_stage_list' },
        { key: 'defect_description', elId: 'defect_description', datalistId: 'defect_description_list' },
        { key: 'line', elId: 'line', datalistId: 'line_list' }
    ];

    fields.forEach(f => {
        const vals = _options[f.key] || [];

        // Populate datalist if exists
        const datalist = document.getElementById(f.datalistId);
        if (datalist) {
            datalist.innerHTML = '';
            vals.forEach(v => {
                const opt = document.createElement('option');
                opt.value = v;
                datalist.appendChild(opt);
            });
        }

        // Populate select if exists
        const sel = document.getElementById(f.elId);
        if (sel && sel.tagName === 'SELECT') {
            // Save currently selected
            const current = sel.value;
            sel.innerHTML = '';
            vals.forEach(v => {
                const o = document.createElement('option');
                o.value = v;
                o.textContent = v;
                sel.appendChild(o);
            });
            // add "Add new..." option
            const addOpt = document.createElement('option');
            addOpt.value = '__add_new__';
            addOpt.textContent = '--- Add new ---';
            sel.appendChild(addOpt);
            // restore if present else default
            sel.value = vals.includes(current) ? current : (vals.length ? vals[0] : '');
        }
    });
}

// Save a new option to server (field: defect_stage/defect_description/line)
function saveOption(field, value, callback) {
    if (!field || !value) {
        if (callback) callback(false);
        return;
    }
    // avoid duplicates locally
    if ((_options[field] || []).includes(value)) {
        if (callback) callback(true);
        return;
    }
    fetch("/api/save_option", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field: field, value: value })
    })
    .then(res => res.json())
    .then(data => {
        if (data.success) {
            _options[field] = _options[field] || [];
            _options[field].push(value);
            populateOptions(_options);
            if (callback) callback(true);
        } else {
            console.error("save_option failed:", data);
            if (callback) callback(false);
        }
    })
    .catch(err => {
        console.error("Error saving option:", err);
        if (callback) callback(false);
    });
}

// When input with datalist loses focus -> if typed value not in list, save it
function attachDatalistAutoSave(fieldKey, inputId, datalistId) {
    const inputEl = document.getElementById(inputId);
    if (!inputEl) return;
    inputEl.addEventListener('blur', function () {
        const val = (this.value || "").trim();
        if (!val) return;
        const existing = _options[fieldKey] || [];
        if (!existing.includes(val)) {
            // Add it
            saveOption(fieldKey, val, function(success) {
                if (!success) {
                    console.warn("Could not save option", fieldKey, val);
                }
            });
        }
    });
}

// For select controls, handle "Add new..." selection
function attachSelectAddNew(fieldKey, selectId) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    sel.addEventListener('change', function () {
        if (this.value === '__add_new__') {
            const newVal = prompt("Enter new value for " + fieldKey.replace('_',' '));
            if (newVal && newVal.trim()) {
                const v = newVal.trim();
                saveOption(fieldKey, v, function(success) {
                    if (success) {
                        sel.value = v;
                    } else {
                        alert("Failed to save new value.");
                    }
                });
            } else {
                // revert selection
                sel.selectedIndex = 0;
            }
        }
    });
}

// --- Fetch part details (POST) ---
function fetchPartDetails(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();

    const field = document.getElementById("fg_part_number");
    if (!field) {
        alert("FG Part Number input not found.");
        return;
    }
    const partNumber = (field.value || "").trim().toUpperCase();
    const pattern = /^[A-Z]{3}\d{9}$/;
    if (!pattern.test(partNumber)) {
        alert("FG Part Number must be 3 uppercase letters followed by 9 digits (e.g., ABC123456789)");
        field.focus();
        return;
    }

    fetch("/api/fetch_part_details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fg_part_number: partNumber })
    })
    .then(response => {
        // if 404 -> part not found (open add modal)
        if (response.status === 404) {
            // open modal to add
            _prefillAndShowAddPartModal(partNumber);
            return null;
        }
        if (!response.ok) {
            return response.json().then(err => {
                throw new Error(err.message || err.error || `HTTP ${response.status}`);
            }).catch(() => {
                throw new Error(`HTTP ${response.status}`);
            });
        }
        return response.json();
    })
    .then(data => {
        if (!data) return; // already handled by 404 path
        if (data.success) {
            const name = data.part_name || "";
            const nameEl = document.getElementById("fg_part_name");
            if (nameEl) {
                nameEl.value = name.toUpperCase();
                nameEl.readOnly = true;
            }
        } else {
            // If server responds with success:false but not 404, show message
            alert(data.message || "Part not found");
        }
    })
    .catch(err => {
        console.error("Error fetching part details:", err);
        alert(err.message || "Failed to fetch part details. Check server logs.");
    });
}

function _prefillAndShowAddPartModal(partNumber) {
    // try several possible modal input ids for compatibility
    const modalNumber = document.getElementById("new_part_number") || document.getElementById("new_fg_part_number") || document.getElementById("new_part_number_modal") || document.getElementById("fg_part_number_modal");
    const modalName = document.getElementById("new_part_name") || document.getElementById("new_fg_part_name") || document.getElementById("new_part_name_modal") || document.getElementById("fg_part_name_modal");

    if (modalNumber) modalNumber.value = partNumber;
    if (modalName) modalName.value = "";

    // show modal (default id 'addPartModal')
    _showModal("addPartModal");
}

// Save new part from modal
// Replace existing saveNewPartFromModal / saveNewPart with this:
function saveNewPartFromModal(event) {
    if (event && event.preventDefault) event.preventDefault();

    const partNumberEl = document.getElementById("new_part_number");
    const partNameEl = document.getElementById("new_part_name");
    const saveBtn = document.getElementById("saveNewPartBtn");

    if (!partNumberEl || !partNameEl) {
        alert("Modal inputs not found.");
        return;
    }

    const partNumber = (partNumberEl.value || "").trim().toUpperCase();
    const partName = (partNameEl.value || "").trim();

    // basic validation
    const pattern = /^[A-Z]{3}\d{9}$/;
    if (!pattern.test(partNumber)) {
        alert("Invalid FG Part Number format.");
        partNumberEl.focus();
        return;
    }
    if (!partName) {
        alert("Please enter Part Name.");
        partNameEl.focus();
        return;
    }

    // disable button to prevent double-click
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.dataset.origText = saveBtn.textContent;
        saveBtn.textContent = "Saving...";
    }

    fetch("/api/save_new_part", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fg_part_number: partNumber, fg_part_name: partName })
    })
    .then(async res => {
        let payload = null;
        try { payload = await res.json(); } catch(e) { /* no json */ }
        if (!res.ok) {
            const msg = payload?.message || payload?.error || `HTTP ${res.status}`;
            throw new Error(msg);
        }
        return payload;
    })
    .then(data => {
        if (data && data.success) {
            // populate main form
            const mainNumber = document.getElementById("fg_part_number");
            const mainName = document.getElementById("fg_part_name");
            if (mainNumber) mainNumber.value = partNumber;
            if (mainName) { mainName.value = partName.toUpperCase(); mainName.readOnly = true; }
            // hide modal safely
            try {
                const m = bootstrap.Modal.getInstance(document.getElementById("addPartModal"));
                if (m) m.hide();
                else _hideModal("addPartModal");
            } catch(e) { _hideModal("addPartModal"); }
        } else {
            throw new Error((data && data.message) || "Failed to save part");
        }
    })
    .catch(err => {
        console.error("Error saving part:", err);
        alert(err.message || "Error saving new part. See server logs.");
    })
    .finally(() => {
        if (saveBtn) {
            saveBtn.disabled = false;
            if (saveBtn.dataset.origText) saveBtn.textContent = saveBtn.dataset.origText;
        }
    });
}

// Ensure listener is attached on DOM ready (add or adjust in your existing DOMContentLoaded)
document.addEventListener("DOMContentLoaded", () => {
    // ... your other DOM ready code ...

    // bind Save button in modal
    const savePartBtn = document.getElementById("saveNewPartBtn");
    if (savePartBtn && !savePartBtn.dataset.bound) {
        savePartBtn.addEventListener("click", saveNewPartFromModal);
        savePartBtn.dataset.bound = "1";
    }
});
// Add entry / render table / submitDefects keep your logic intact:
function addEntry() {
    const partNumber = (document.getElementById("fg_part_number") || {}).value?.trim();
    const partName = (document.getElementById("fg_part_name") || {}).value?.trim();
    const project = (document.getElementById("project") || {}).value?.trim();
    const defectStage = (document.getElementById("defect_stage") || {}).value?.trim();
    const defectDescription = (document.getElementById("defect_description") || {}).value?.trim();
    const line = (document.getElementById("line") || {}).value?.trim();
    const supplierProcess = (document.getElementById("supplier_process") || {}).value || "Supplier";
    const operatorName = (document.getElementById("operator_name") || {}).value?.trim();
    const inspectorCode = (document.getElementById("inspector_code") || {}).value?.trim();
    const remarks = (document.getElementById("remarks") || {}).value?.trim();

    if (!partNumber || !partName || !defectStage || !defectDescription || !line) {
        alert("Please fill all required fields before adding an entry.");
        return;
    }

    const srNo = defectDetails.length + 1;
    const date = new Date().toISOString().split("T")[0];

    const entry = {
        "Sr. No.": srNo,
        "Date": date,
        "FG Part No.": partNumber,
        "Project": project || partName,
        "Defect Stage": defectStage,
        "Defect Description": defectDescription,
        "Line": line,
        "Supplier/Process": supplierProcess,
        "Operator Name": operatorName,
        "Inspector Code": inspectorCode,
        "Remarks": remarks
    };

    defectDetails.push(entry);
    renderTable();
    clearDefectFields();
}

function renderTable() {
    let tableBody = document.querySelector("#entries_table tbody");
    if (!tableBody) tableBody = document.getElementById("defectTableBody") || document.getElementById("defects_table_body");
    if (!tableBody) {
        console.warn("Table body not found.");
        return;
    }

    tableBody.innerHTML = "";
    defectDetails.forEach(entry => {
        const tr = document.createElement("tr");
        const cols = ["Sr. No.", "Date", "FG Part No.", "Project", "Defect Stage", "Defect Description", "Line", "Supplier/Process", "Operator Name", "Inspector Code", "Remarks"];
        cols.forEach(k => {
            const td = document.createElement("td");
            td.textContent = entry[k] !== undefined ? entry[k] : "";
            tr.appendChild(td);
        });
        tableBody.appendChild(tr);
    });
}

function clearDefectFields() {
    const ids = ["defect_stage", "defect_description", "line", "supplier_process", "operator_name", "inspector_code", "remarks"];
    ids.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            if (el.tagName === "SELECT") el.selectedIndex = 0;
            else el.value = "";
        }
    });
}

function submitDefects() {
    if (defectDetails.length === 0) {
        alert("No defects to submit.");
        return;
    }

    const productionQty = parseInt(prompt("Enter Production Quantity:"), 10);
    if (!productionQty || isNaN(productionQty) || productionQty <= 0) {
        alert("Invalid production quantity.");
        return;
    }

    fetch("/api/submit_defects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defects: defectDetails, production_quantity: productionQty })
    })
    .then(res => {
        if (!res.ok) {
            return res.json().then(err => { throw new Error(err.message || `HTTP ${res.status}`); });
        }
        return res.json();
    })
    .then(data => {
        if (data.success) {
            alert(data.message || "Submitted successfully.");
            defectDetails = [];
            renderTable();
        } else {
            alert(data.message || "Submission failed.");
        }
    })
    .catch(err => {
        console.error("Error submitting defects:", err);
        alert(err.message || "Failed to submit. See console.");
    });
}

// DOM ready
document.addEventListener("DOMContentLoaded", () => {
    // Force uppercase on FG Part Number input while typing
    const fgPartInput = document.getElementById("fg_part_number");
    if (fgPartInput) {
        fgPartInput.addEventListener("input", function () {
            this.value = this.value.toUpperCase();
        });
    }
    // Attach fetch button
    const fetchBtn = document.getElementById("fetchBtn") || document.getElementById("fetch_part_btn") || document.querySelector("button[onclick='fetchPartDetails(event)']");
    if (fetchBtn && !fetchBtn.getAttribute('data-bound')) {
        fetchBtn.addEventListener("click", fetchPartDetails);
        fetchBtn.setAttribute('data-bound', '1');
    }

    // Attach save new part button in modal
    const savePartBtn = document.getElementById("saveNewPartBtn") || document.querySelector("#addPartModal .btn-success") || document.querySelector("#addPartModal .btn-primary");
    if (savePartBtn && !savePartBtn.getAttribute('data-bound')) {
        savePartBtn.addEventListener("click", saveNewPartFromModal);
        savePartBtn.setAttribute('data-bound', '1');
    }

    // Load existing options from server and populate lists/selects
    fetch("/api/load_options")
        .then(res => res.json())
        .then(data => {
            if (data && typeof data === 'object') {
                populateOptions(data);
            }
            // attach datalist auto-save & select add-new handlers
            attachDatalistAutoSave('defect_stage', 'defect_stage', 'defect_stage_list');
            attachDatalistAutoSave('defect_description', 'defect_description', 'defect_description_list');
            attachDatalistAutoSave('line', 'line', 'line_list');

            attachSelectAddNew('defect_stage', 'defect_stage');
            attachSelectAddNew('defect_description', 'defect_description');
            attachSelectAddNew('line', 'line');
        })
        .catch(err => {
            console.error("Error loading options:", err);
        });
});
