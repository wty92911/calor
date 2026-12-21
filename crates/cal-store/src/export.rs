//! Full personal data export.

use crate::ai::calibrations_for_user;
use crate::cheers::cheers_for_user;
use crate::codec::now_ts;
use crate::exercises::exercises_since;
use crate::foods::all_foods;
use crate::meals::all_meals;
use crate::profile::find_profile;
use crate::templates::all_templates;
use crate::types::UserExportBundle;
use crate::users::find_user;
use crate::weights::weights_since;
use crate::{Store, StoreError};

impl Store {
    /// Snapshot of everything `user_id` owns. The connection lock is held throughout, so the
    /// bundle is consistent. Password hashes and sessions are never included.
    pub fn export_user_data(&self, user_id: &str) -> Result<UserExportBundle, StoreError> {
        let conn = self.conn();
        let user = find_user(&conn, user_id)?.ok_or(StoreError::NotFound("用户"))?;
        Ok(UserExportBundle {
            exported_at: now_ts(),
            profile: find_profile(&conn, user_id)?,
            weights: weights_since(&conn, user_id, None)?,
            foods: all_foods(&conn, user_id)?,
            templates: all_templates(&conn, user_id)?,
            meals: all_meals(&conn, user_id)?,
            exercises: exercises_since(&conn, user_id, None)?,
            calibrations: calibrations_for_user(&conn, user_id)?,
            cheers: cheers_for_user(&conn, user_id)?,
            user,
        })
    }
}
