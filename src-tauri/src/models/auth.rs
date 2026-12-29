use serde::Serialize;
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthenticatedUser {
    pub id: String,
    pub name: String,
    pub username: String,
    pub role: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginResponse {
    pub session_token: String,
    pub user: AuthenticatedUser,
}

#[derive(Default)]
pub struct AuthSessionStore {
    sessions: Mutex<HashMap<String, StoredSession>>,
}

struct StoredSession {
    user: AuthenticatedUser,
    last_activity: Instant,
}

impl AuthSessionStore {
    pub fn insert(&self, token: String, user: AuthenticatedUser) -> Result<(), String> {
        self.sessions
            .lock()
            .map_err(|_| "No se pudo crear la sesión.".to_owned())?
            .insert(
                token,
                StoredSession {
                    user,
                    last_activity: Instant::now(),
                },
            );
        Ok(())
    }

    pub fn remove(&self, token: &str) -> Result<(), String> {
        self.sessions
            .lock()
            .map_err(|_| "No se pudo cerrar la sesión.".to_owned())?
            .remove(token);
        Ok(())
    }

    pub fn get_user(&self, token: &str) -> Result<AuthenticatedUser, String> {
        let mut sessions = self
            .sessions
            .lock()
            .map_err(|_| "No se pudo comprobar la sesión.".to_owned())?;
        let expired = sessions
            .get(token)
            .map(|session| session.last_activity.elapsed() >= Duration::from_secs(12 * 60 * 60))
            .unwrap_or(true);
        if expired {
            sessions.remove(token);
            return Err("La sesión no es válida o expiró.".to_owned());
        }
        let session = sessions
            .get_mut(token)
            .ok_or_else(|| "La sesión no es válida o expiró.".to_owned())?;
        session.last_activity = Instant::now();
        Ok(session.user.clone())
    }

    pub fn invalidate_user(&self, user_id: &str) -> Result<(), String> {
        self.sessions
            .lock()
            .map_err(|_| "No se pudieron revocar las sesiones de la cuenta.".to_owned())?
            .retain(|_, session| session.user.id != user_id);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: &str) -> AuthenticatedUser {
        AuthenticatedUser {
            id: id.to_owned(),
            name: id.to_owned(),
            username: id.to_owned(),
            role: "cashier".to_owned(),
        }
    }

    #[test]
    fn invalidating_an_account_revokes_all_its_sessions_only() {
        let sessions = AuthSessionStore::default();
        sessions.insert("first".to_owned(), user("target")).unwrap();
        sessions
            .insert("second".to_owned(), user("target"))
            .unwrap();
        sessions.insert("other".to_owned(), user("other")).unwrap();

        sessions.invalidate_user("target").unwrap();

        assert!(sessions.get_user("first").is_err());
        assert!(sessions.get_user("second").is_err());
        assert_eq!(sessions.get_user("other").unwrap().id, "other");
    }
}
