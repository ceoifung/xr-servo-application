use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Locale-independent message shared by IPC, per-register errors and extensions.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Fault {
    pub code: String,
    #[serde(default = "empty_params")]
    pub params: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}
fn empty_params() -> Value {
    json!({})
}
pub fn deserialize_extension_error<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Fault>, D::Error> {
    Ok(Option::<Value>::deserialize(deserializer)?.map(Fault::extension))
}
impl Fault {
    pub fn new(code: &str) -> Self {
        Self {
            code: code.into(),
            params: empty_params(),
            detail: None,
        }
    }
    pub fn diagnostic(code: &str, detail: impl ToString) -> Self {
        Self {
            detail: Some(detail.to_string()),
            ..Self::new(code)
        }
    }
    pub fn extension(value: Value) -> Self {
        // A third-party code is interpreted only by the frontend's allowlisted catalog.
        if let Ok(message) = serde_json::from_value::<Self>(value.clone()) {
            if message.params.is_object() {
                return message;
            }
        }
        Self::diagnostic("errors.extensionReported", value)
    }
    pub fn is_timeout(&self) -> bool {
        self.code == "errors.responseTimeout"
    }
}
impl From<&str> for Fault {
    fn from(code: &str) -> Self {
        Self::new(code)
    }
}
impl From<String> for Fault {
    fn from(detail: String) -> Self {
        Self::diagnostic("errors.internal", detail)
    }
}
impl std::fmt::Display for Fault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.code)
    }
}
impl std::error::Error for Fault {}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wire_format_and_legacy_extension_errors() {
        let error = Fault::extension(json!({"code":"errors.readOnly","params":{}}));
        assert_eq!(
            serde_json::to_value(error).unwrap()["code"],
            "errors.readOnly"
        );
        assert_eq!(
            Fault::extension(json!("校验失败")).code,
            "errors.extensionReported"
        );
        assert!(Fault::new("errors.responseTimeout").is_timeout());
    }

    #[test]
    fn serial_and_extension_failures_use_codes() {
        let mut session = crate::bus::Session::new();
        assert_eq!(
            crate::bus::set_port_baud(&mut session, 0).unwrap_err().code,
            "errors.invalidBaud"
        );
        assert_eq!(
            crate::script_bus::ping(&mut session, 1).unwrap_err().code,
            "errors.noExtension"
        );
        let rt = crate::extension::Runtime::new(r#"
            globalThis.Extension = class {
                encode() { throw {code:'project.deviceReturnedError',params:{status:42}}; }
                decode() { return {status:'frame',consumed:1,error:{code:'errors.readOnly',params:{}}}; }
            };
        "#).unwrap();
        let thrown = rt.call("encode", json!({})).unwrap_err();
        assert_eq!(thrown.code, "project.deviceReturnedError");
        assert_eq!(thrown.params["status"], 42);
        let decoded = crate::script_bus::decode(&rt, &[1], &Value::Null).unwrap();
        assert_eq!(decoded.error.unwrap().code, "errors.readOnly");
    }

    #[test]
    fn extension_translation_metadata_survives_ipc_round_trip() {
        let info =
            crate::extension::load_info(include_str!("../../servo_sdk/extensions/xr-3230/extension.js"))
                .unwrap();
        let mut value = serde_json::to_value(info).unwrap();
        value["registers"] = json!([{
            "id": "firmwareMajor",
            "key": "reg.firmwareMajor",
            "address": 0,
            "name": "固件主版本号",
            "access": "r",
            "size": 1
        }]);
        value["buttons"] = json!([{"id":"move","group":"motion","label":"Move","key":"btn.move"}]);
        value["resources"] = json!([{"name":"Manual","url":"manual.pdf","key":"res.manual"}]);
        value["extraActions"] = json!([{"id":"test","label":"Test","key":"btn.test"}]);
        let decoded: crate::model::ExtensionInfo = serde_json::from_value(value).unwrap();
        let result = serde_json::to_value(decoded).unwrap();
        assert_eq!(result["registers"][0]["id"], "firmwareMajor");
        assert_eq!(result["registers"][0]["key"], "reg.firmwareMajor");
        assert_eq!(result["buttons"][0]["key"], "btn.move");
        assert_eq!(result["resources"][0]["key"], "res.manual");
        assert_eq!(result["extraActions"][0]["key"], "btn.test");
    }
}
