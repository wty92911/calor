//! SQLite WAL persistence and local photo storage for Calor.
//!
//! [`Store`] is the only owner of the database connection and the photo directory.
//! Every personal read or write takes an explicit `user_id` and is scoped to it.

#![forbid(unsafe_code)]

mod ai;
mod cheers;
mod codec;
mod error;
mod exercises;
mod export;
mod foods;
mod meals;
mod photos;
mod profile;
mod schema;
mod store;
mod templates;
mod types;
mod users;
mod weights;

#[cfg(test)]
mod tests;

pub use error::StoreError;
pub use photos::{ALLOWED_PHOTO_EXTENSIONS, MAX_PHOTO_BYTES};
pub use schema::SCHEMA_VERSION;
pub use store::Store;
pub use types::{
    AiCalibration, AiSettingsRecord, FamilyCheer, FoodPatch, InviteCode, MealPatch, NewCalibration,
    NewExercise, NewFood, NewMeal, NewTemplate, NewUser, PrivacyUpdate, SessionRecord, SessionUser,
    TemplatePatch, UserExportBundle, UserWithPassword,
};
