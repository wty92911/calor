//! Pure in-memory domain core for Calor: nutrition math, weight smoothing,
//! adaptive TDEE, built-in Chinese food database, and MET exercise presets.

#![forbid(unsafe_code)]

pub mod exercise;
pub mod foods;
pub mod model;
pub mod plan;
pub mod weight;

pub use exercise::{EXERCISE_PRESETS, calculate_met_kcal, find_exercise_preset};
pub use foods::{BUILTIN_FOODS, search_builtin_foods};
pub use model::*;
pub use plan::{calculate_bmr, calculate_formula_tdee, calculate_plan_summary};
pub use weight::{compute_weight_trend, theil_sen_slope_kg_per_day};

#[cfg(test)]
mod tests;
