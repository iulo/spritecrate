#!/usr/bin/env python3
"""Offline CP-SAT single-page packing benchmark (fixed orientation).

Input and output use anonymous rectangles and integer geometry only.
"""
import argparse
import json
import math
import sys
import time
from ortools.sat.python import cp_model


def ceil_div(value, divisor):
    return (value + divisor - 1) // divisor


def normalize_case(raw):
    rectangles = raw["rectangles"]
    options = raw.get("options") or {}
    max_width = int(options["maxWidth"])
    max_height = int(options["maxHeight"])
    padding = int(options.get("padding", 0))
    border = int(options.get("border", 0))
    extrude = int(options.get("extrude", 0))
    block_width = int(options.get("blockWidth", 1))
    block_height = int(options.get("blockHeight", 1))
    metric = raw.get("metric")
    if metric is None:
        metric = "pixels" if block_width == 1 and block_height == 1 else "blocks"
    derived = []
    for rectangle in rectangles:
        width = int(rectangle["width"])
        height = int(rectangle["height"])
        derived.append(
            {
                "w": width + 2 * extrude + padding,
                "h": height + 2 * extrude + padding,
            }
        )
    bin_max_width = max_width - 2 * border + padding
    bin_max_height = max_height - 2 * border + padding
    min_bin_width = max(item["w"] for item in derived)
    min_bin_height = max(item["h"] for item in derived)
    offset = 2 * border - padding
    return {
        "id": raw.get("id", "anonymous"),
        "rectangles": rectangles,
        "maxWidth": max_width,
        "maxHeight": max_height,
        "padding": padding,
        "border": border,
        "extrude": extrude,
        "blockWidth": block_width,
        "blockHeight": block_height,
        "metric": metric,
        "derived": derived,
        "binMaxWidth": bin_max_width,
        "binMaxHeight": bin_max_height,
        "minBinWidth": min_bin_width,
        "minBinHeight": min_bin_height,
        "minWidth": min_bin_width + offset,
        "minHeight": min_bin_height + offset,
        "offset": offset,
        "totalRectangleArea": sum(item["w"] * item["h"] for item in derived),
        "fits": min_bin_width <= bin_max_width and min_bin_height <= bin_max_height,
    }


def objective_for(spec, width, height):
    return ceil_div(width, spec["blockWidth"]) * ceil_div(height, spec["blockHeight"])


def compute_area_lower_bound(spec):
    if not spec["fits"]:
        return None
    lower_bound = None
    for bin_width in range(spec["minBinWidth"], spec["binMaxWidth"] + 1):
        bin_height = max(
            spec["minBinHeight"],
            ceil_div(spec["totalRectangleArea"], bin_width),
        )
        if bin_height > spec["binMaxHeight"]:
            continue
        width = bin_width + spec["offset"]
        height = bin_height + spec["offset"]
        if width < 1 or height < 1:
            continue
        value = objective_for(spec, width, height)
        if lower_bound is None or value < lower_bound:
            lower_bound = value
    return lower_bound


def validate_hint(spec, hint):
    if not hint or not isinstance(hint, dict):
        return None, ["hint must be an object"]
    placements = hint.get("placements")
    if not isinstance(placements, list) or len(placements) != len(spec["derived"]):
        return None, ["hint placements must match rectangle count"]
    errors = []
    normalized = []
    used_width = 0
    used_height = 0
    for index, placement in enumerate(placements):
        if not isinstance(placement, dict):
            errors.append(f"placement {index} must be an object")
            continue
        try:
            x = int(placement["x"])
            y = int(placement["y"])
            w = int(placement["w"])
            h = int(placement["h"])
        except (KeyError, TypeError, ValueError):
            errors.append(f"placement {index} needs integer x, y, w, h")
            continue
        expected = spec["derived"][index]
        if w != expected["w"] or h != expected["h"]:
            errors.append(f"placement {index} has wrong dimensions")
        if x < 0 or y < 0:
            errors.append(f"placement {index} has negative origin")
        if x + w > spec["binMaxWidth"] or y + h > spec["binMaxHeight"]:
            errors.append(f"placement {index} exceeds bin limits")
        used_width = max(used_width, x + w)
        used_height = max(used_height, y + h)
        normalized.append({"x": x, "y": y, "w": w, "h": h})
    for i in range(len(normalized)):
        a = normalized[i]
        for j in range(i + 1, len(normalized)):
            b = normalized[j]
            if (
                a["x"] + a["w"] > b["x"]
                and b["x"] + b["w"] > a["x"]
                and a["y"] + a["h"] > b["y"]
                and b["y"] + b["h"] > a["y"]
            ):
                errors.append(f"placements {i} and {j} overlap")
    if used_width <= 0 or used_height <= 0:
        errors.append("hint has no positive extent")
    width = used_width + spec["offset"]
    height = used_height + spec["offset"]
    if width < 1 or height < 1:
        errors.append("hint output dimensions are invalid")
    if width > spec["maxWidth"] or height > spec["maxHeight"]:
        errors.append("hint output exceeds limits")
    if errors:
        return None, errors
    objective = objective_for(spec, width, height)
    return (
        {
            "width": width,
            "height": height,
            "usedWidth": used_width,
            "usedHeight": used_height,
            "objective": objective,
            "placements": normalized,
        },
        [],
    )


def solve_case(raw, time_limit, seed):
    spec = normalize_case(raw)
    started_wall = time.perf_counter()
    result = {
        "id": spec["id"],
        "metric": spec["metric"],
        "rectangle_count": len(spec["rectangles"]),
        "block_width": spec["blockWidth"],
        "block_height": spec["blockHeight"],
        "max_width": spec["maxWidth"],
        "max_height": spec["maxHeight"],
    }
    area_lower_bound = compute_area_lower_bound(spec)
    result["area_lower_bound"] = area_lower_bound
    hint_layout, hint_errors = validate_hint(spec, raw.get("hint"))
    result["hint_valid"] = hint_layout is not None
    result["hint_objective"] = hint_layout["objective"] if hint_layout else None
    if hint_errors:
        result["hint_errors"] = hint_errors
    if not spec["fits"]:
        result.update(
            {
                "status": "infeasible",
                "proven": False,
                "solver_status": "PREPROCESS_INFEASIBLE",
                "upper_bound": None,
                "lower_bound": None,
                "solver_bound": None,
                "solution": None,
                "solve_time": 0.0,
                "wall_time": time.perf_counter() - started_wall,
                "error": "rectangle does not fit the configured limits",
            }
        )
        return result

    model = cp_model.CpModel()
    count = len(spec["derived"])
    xs = []
    ys = []
    end_xs = []
    end_ys = []
    x_intervals = []
    y_intervals = []
    for index, rectangle in enumerate(spec["derived"]):
        w = rectangle["w"]
        h = rectangle["h"]
        x = model.new_int_var(0, spec["binMaxWidth"] - w, f"x_{index}")
        y = model.new_int_var(0, spec["binMaxHeight"] - h, f"y_{index}")
        end_x = model.new_int_var(w, spec["binMaxWidth"], f"ex_{index}")
        end_y = model.new_int_var(h, spec["binMaxHeight"], f"ey_{index}")
        model.add(end_x == x + w)
        model.add(end_y == y + h)
        xs.append(x)
        ys.append(y)
        end_xs.append(end_x)
        end_ys.append(end_y)
        x_intervals.append(model.new_interval_var(x, w, end_x, f"ix_{index}"))
        y_intervals.append(model.new_interval_var(y, h, end_y, f"iy_{index}"))

    used_width = model.new_int_var(spec["minBinWidth"], spec["binMaxWidth"], "used_w")
    used_height = model.new_int_var(spec["minBinHeight"], spec["binMaxHeight"], "used_h")
    model.add_max_equality(used_width, end_xs)
    model.add_max_equality(used_height, end_ys)
    model.add_no_overlap_2d(x_intervals, y_intervals)

    width_var = model.new_int_var(spec["minWidth"], spec["maxWidth"], "out_w")
    height_var = model.new_int_var(spec["minHeight"], spec["maxHeight"], "out_h")
    model.add(width_var == used_width + spec["offset"])
    model.add(height_var == used_height + spec["offset"])

    block_width = spec["blockWidth"]
    block_height = spec["blockHeight"]
    num_width = model.new_int_var(
        spec["minWidth"] + block_width - 1,
        spec["maxWidth"] + block_width - 1,
        "ceil_w_num",
    )
    num_height = model.new_int_var(
        spec["minHeight"] + block_height - 1,
        spec["maxHeight"] + block_height - 1,
        "ceil_h_num",
    )
    model.add(num_width == width_var + block_width - 1)
    model.add(num_height == height_var + block_height - 1)
    max_u = ceil_div(spec["maxWidth"], block_width)
    max_v = ceil_div(spec["maxHeight"], block_height)
    u = model.new_int_var(ceil_div(spec["minWidth"], block_width), max_u, "blocks_w")
    v = model.new_int_var(ceil_div(spec["minHeight"], block_height), max_v, "blocks_h")
    model.add_division_equality(u, num_width, block_width)
    model.add_division_equality(v, num_height, block_height)

    objective_lower = area_lower_bound if area_lower_bound is not None else 1
    objective = model.new_int_var(objective_lower, max_u * max_v, "objective")
    model.add_multiplication_equality(objective, [u, v])
    model.minimize(objective)

    if hint_layout:
        for index, placement in enumerate(hint_layout["placements"]):
            model.add_hint(xs[index], placement["x"])
            model.add_hint(ys[index], placement["y"])
            model.add_hint(end_xs[index], placement["x"] + placement["w"])
            model.add_hint(end_ys[index], placement["y"] + placement["h"])
        model.add_hint(used_width, hint_layout["usedWidth"])
        model.add_hint(used_height, hint_layout["usedHeight"])
        model.add_hint(width_var, hint_layout["width"])
        model.add_hint(height_var, hint_layout["height"])
        model.add_hint(
            num_width, hint_layout["width"] + block_width - 1
        )
        model.add_hint(
            num_height, hint_layout["height"] + block_height - 1
        )
        model.add_hint(u, ceil_div(hint_layout["width"], block_width))
        model.add_hint(v, ceil_div(hint_layout["height"], block_height))
        model.add_hint(objective, hint_layout["objective"])

    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = seed
    solver.parameters.max_time_in_seconds = time_limit
    solver.parameters.log_search_progress = False
    started_solve = time.perf_counter()
    status = solver.solve(model)
    solve_time = time.perf_counter() - started_solve
    raw_status = solver.status_name(status)

    has_solver_solution = status in (cp_model.OPTIMAL, cp_model.FEASIBLE)
    if not has_solver_solution and status not in (cp_model.INFEASIBLE, cp_model.MODEL_INVALID):
        try:
            if solver.num_solutions() > 0:
                has_solver_solution = True
        except Exception:
            pass

    solver_solution = None
    solver_objective = None
    if has_solver_solution:
        placements = []
        used_w = 0
        used_h = 0
        for index, rectangle in enumerate(spec["derived"]):
            x = solver.value(xs[index])
            y = solver.value(ys[index])
            placements.append({"x": x, "y": y, "w": rectangle["w"], "h": rectangle["h"]})
            used_w = max(used_w, x + rectangle["w"])
            used_h = max(used_h, y + rectangle["h"])
        width = used_w + spec["offset"]
        height = used_h + spec["offset"]
        actual_objective = objective_for(spec, width, height)
        reported_objective = int(round(solver.objective_value))
        solver_objective = actual_objective
        solver_solution = {
            "width": width,
            "height": height,
            "usedWidth": used_w,
            "usedHeight": used_h,
            "objective": actual_objective,
            "reported_objective": reported_objective,
            "placements": placements,
        }

    solver_bound_raw = None
    solver_bound = None
    if status not in (cp_model.INFEASIBLE, cp_model.MODEL_INVALID):
        try:
            bound_value = float(solver.best_objective_bound)
            if math.isfinite(bound_value):
                solver_bound_raw = bound_value
                if bound_value > 0:
                    solver_bound = int(math.ceil(bound_value - 1e-6))
        except Exception:
            solver_bound_raw = None

    chosen_solution = None
    upper_bound = None
    lower_bound = None
    final_status = "error"
    proven = False
    error = None

    if status == cp_model.MODEL_INVALID:
        final_status = "error"
        error = "CP-SAT model invalid"
    elif status == cp_model.INFEASIBLE:
        if hint_layout:
            final_status = "error"
            error = "valid hint supplied but model was infeasible"
            chosen_solution = hint_layout
            upper_bound = hint_layout["objective"]
        else:
            final_status = "infeasible"
    elif status == cp_model.OPTIMAL and solver_solution:
        if hint_layout and hint_layout["objective"] < solver_solution["objective"]:
            final_status = "error"
            error = "hint objective is better than CP-SAT optimal objective"
        else:
            final_status = "optimal"
        proven = True
        chosen_solution = solver_solution
        upper_bound = solver_solution["objective"]
        lower_bound = solver_solution["objective"]
    else:
        # FEASIBLE or UNKNOWN (time limit). Pick the best verified incumbent.
        candidates = []
        if solver_solution:
            candidates.append(solver_solution)
        if hint_layout:
            candidates.append(hint_layout)
        if candidates:
            chosen_solution = min(candidates, key=lambda item: (item["objective"], item["width"] * item["height"]))
            upper_bound = chosen_solution["objective"]
            lower_bound = area_lower_bound
            if solver_bound is not None:
                lower_bound = max(lower_bound or 0, solver_bound)
            if lower_bound is None:
                lower_bound = 0
            if lower_bound > upper_bound:
                lower_bound = upper_bound
            if solver_solution:
                final_status = "feasible"
            else:
                final_status = "timeout"
        else:
            final_status = "unknown"
            lower_bound = area_lower_bound
            if solver_bound is not None:
                lower_bound = max(lower_bound or 0, solver_bound)

    if final_status == "optimal" and solver_solution and solver_solution["reported_objective"] != solver_solution["objective"]:
        error = "solver reported objective differs from layout objective"
        final_status = "error"

    result.update(
        {
            "status": final_status,
            "proven": proven,
            "solver_status": raw_status,
            "upper_bound": upper_bound,
            "lower_bound": lower_bound,
            "gap": (upper_bound - lower_bound) if upper_bound is not None and lower_bound is not None else None,
            "solver_bound": solver_bound,
            "solver_bound_raw": solver_bound_raw,
            "solver_objective": solver_objective,
            "solution": chosen_solution,
            "solve_time": solve_time,
            "wall_time": time.perf_counter() - started_wall,
            "num_conflicts": solver.num_conflicts,
            "num_branches": solver.num_branches,
            "error": error,
        }
    )
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--time-limit", type=float, default=3.0)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    with open(args.input, "r", encoding="utf-8") as handle:
        payload = json.load(handle)
    cases = payload["cases"] if isinstance(payload, dict) else payload
    results = []
    for index, raw_case in enumerate(cases):
        result = solve_case(raw_case, args.time_limit, args.seed)
        results.append(result)
        if not args.quiet:
            print(
                f"[{index + 1}/{len(cases)}] {result['id']}: {result['status']} "
                f"upper={result['upper_bound']} lower={result['lower_bound']} "
                f"time={result['wall_time']:.2f}s",
                file=sys.stderr,
                flush=True,
            )
    output = {
        "meta": {
            "solver": "OR-Tools CP-SAT",
            "ortools_version": __import__("ortools").__version__,
            "time_limit": args.time_limit,
            "seed": args.seed,
            "workers": 1,
            "objective": "ceil(W / blockWidth) * ceil(H / blockHeight)",
        },
        "cases": results,
    }
    with open(args.output, "w", encoding="utf-8") as handle:
        json.dump(output, handle, indent=2)
        handle.write("\n")


if __name__ == "__main__":
    main()
