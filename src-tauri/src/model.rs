use serde::{Deserialize, Serialize};

fn legacy_api() -> u32 {
    1
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SerialSettings {
    pub data_bits: u8,
    pub stop_bits: u8,
    pub parity: String,
}
impl Default for SerialSettings {
    fn default() -> Self {
        Self {
            data_bits: 8,
            stop_bits: 1,
            parity: "none".into(),
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    #[serde(default)]
    pub schema: u32,
    pub extensions: Vec<CatalogEntry>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntry {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub url: String,
    pub cover: String,
    #[serde(default)]
    pub capabilities: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionInfo {
    #[serde(default = "legacy_api")]
    pub api_version: u32,
    #[serde(default)]
    pub serial: SerialSettings,
    pub id: String,
    pub name: String,
    pub description: String,
    pub version: String,
    #[serde(default)]
    pub cover: String,
    pub baudrates: Vec<u32>,
    pub default_baud: u32,
    #[serde(default)]
    pub scan: ScanRange,
    pub broadcast_id: u32,
    pub protocol: ProtocolSpec,
    pub motion: MotionSpec,
    pub registers: Vec<RegisterDef>,
    #[serde(default)]
    pub operations: Operations,
    #[serde(default)]
    pub resources: Vec<ResourceLink>,
    #[serde(default)]
    pub extra_actions: Vec<ExtraAction>,
    /// 控制页按钮。`group` 为 `motion` 或 `config`，`input` 为 `id` 或 `baud`。
    #[serde(default)]
    pub buttons: Vec<UiButton>,
    /// 界面行。有内容时参数页按这些行渲染，数值由扩展的 readParameters 填入。
    #[serde(default)]
    pub rows: Vec<ViewRow>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiButton {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub id: String,
    pub group: String,
    pub label: String,
    #[serde(default)]
    pub input: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanRange {
    pub from: u32,
    pub to: u32,
}

impl Default for ScanRange {
    fn default() -> Self {
        Self { from: 0, to: 253 }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProtocolSpec {
    /// `v1` 是飞特 / 德晟 / 幻尔这一类帧，`v2` 是 GDC 使用的协议 2，`custom` 交给扩展函数。
    pub family: String,
    #[serde(default)]
    pub tx_header: Vec<u8>,
    #[serde(default)]
    pub rx_header: Vec<u8>,
    #[serde(default = "default_endian")]
    pub endian: String,
}

fn default_endian() -> String {
    "little".into()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MotionSpec {
    pub min: f64,
    pub max: f64,
    pub center: f64,
    #[serde(default)]
    pub speed: Option<f64>,
    #[serde(default)]
    pub accel: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterDef {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub address: u32,
    pub name: String,
    #[serde(default)]
    pub area: String,
    pub access: String,
    pub size: u8,
    #[serde(default)]
    pub signed: bool,
    #[serde(default)]
    pub sign_bit: Option<u8>,
    #[serde(default = "one_scale")]
    pub scale: f64,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub chart: bool,
    #[serde(default = "yes")]
    pub chart_default: bool,
    #[serde(default)]
    pub gauge: Option<GaugeSpec>,
}

fn one_scale() -> f64 {
    1.0
}
fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GaugeSpec {
    pub min: f64,
    pub max: f64,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Operations {
    #[serde(default, rename = "move")]
    pub move_to: Option<MoveOp>,
    #[serde(default)]
    pub torque_on: Option<ByteWrite>,
    #[serde(default)]
    pub torque_off: Option<ByteWrite>,
    #[serde(default)]
    pub set_center: Option<ByteWrite>,
    #[serde(default)]
    pub unlock_eprom: Option<ByteWrite>,
    #[serde(default)]
    pub lock_eprom: Option<ByteWrite>,
    #[serde(default)]
    pub set_id: Option<IdOp>,
    #[serde(default)]
    pub set_baud: Option<BaudOp>,
    #[serde(default)]
    pub factory_reset: Option<ByteWrite>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveOp {
    pub address: u32,
    pub fields: Vec<MoveField>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveField {
    #[serde(default)]
    pub field: String,
    #[serde(default)]
    pub size: u8,
    #[serde(default)]
    pub signed: bool,
    #[serde(default, rename = "const")]
    pub constant: Vec<u8>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ByteWrite {
    pub address: u32,
    #[serde(default)]
    pub data: Vec<u8>,
    /// `position` 时用当前滑条位置按 size 组字节。
    #[serde(default)]
    pub from: String,
    #[serde(default)]
    pub size: u8,
    #[serde(default)]
    pub signed: bool,
    /// `same`、`broadcast`、`new`
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub follow: Vec<ByteWrite>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IdOp {
    pub address: u32,
    pub size: u8,
    #[serde(default)]
    pub unlock: bool,
    /// `new` 表示用新 ID 再锁 EPROM。
    #[serde(default)]
    pub relock: String,
    #[serde(default)]
    pub follow: Vec<ByteWrite>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BaudOp {
    pub address: u32,
    pub size: u8,
    /// `index`、`div100`、`raw`、`map`
    pub encode: String,
    #[serde(default)]
    pub index_base: i32,
    #[serde(default)]
    pub map: serde_json::Map<String, serde_json::Value>,
    #[serde(default)]
    pub unlock: bool,
    /// `switch` 立刻改本机串口，`reboot` 只提示重新上电。
    #[serde(default)]
    pub apply: String,
    #[serde(default)]
    pub follow: Vec<ByteWrite>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtraAction {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub writes: Vec<ByteWrite>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceLink {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewRow {
    pub id: String,
    pub name: String,
    /// 读或写这条参数时使用的寄存器地址或命令号。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub address: Option<u32>,
    #[serde(default)]
    pub access: String,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub chart: bool,
    #[serde(default = "yes")]
    pub chart_default: bool,
    #[serde(default)]
    pub gauge: Option<GaugeSpec>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParameterRow {
    pub id: String,
    pub name: String,
    pub access: String,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub value: Option<f64>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub error: Option<crate::error::Fault>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterValue {
    pub address: u32,
    pub value: Option<f64>,
    pub error: Option<crate::error::Fault>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    #[serde(default)]
    pub id: String,
    pub address: u32,
    pub role: String,
    pub name: String,
    pub value: f64,
    pub unit: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    pub message: crate::error::Fault,
    pub switched_baud: Option<u32>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JsRecipe {
    #[serde(default)]
    pub writes: Vec<ByteWrite>,
    #[serde(default)]
    pub transfer: Option<JsTransfer>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JsTransfer {
    pub tx: Vec<u8>,
    #[serde(default = "yes")]
    pub expect_response: bool,
}
