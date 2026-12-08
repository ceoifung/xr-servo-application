//! API 2 owns its wire format. This layer never invokes a built-in checksum/parser.
use crate::error::Fault;
use crate::{
    bus::{self, Session},
    extension::{self, Runtime},
    model::*,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    io::{ErrorKind, Read, Write},
    time::{Duration, Instant},
};

pub const MAX_BUFFER: usize = 16_384;
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Encoded {
    pub tx: Vec<u8>,
    pub expect_response: bool,
    pub timeout_ms: u64,
    #[serde(default)]
    pub context: Value,
}
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Decoded {
    pub status: String,
    pub consumed: usize,
    #[serde(default)]
    pub value: Value,
    #[serde(
        default,
        deserialize_with = "crate::error::deserialize_extension_error"
    )]
    pub error: Option<Fault>,
    #[serde(default = "yes")]
    pub matched: bool,
}
fn yes() -> bool {
    true
}
fn is_new(s: &Session) -> Result<bool, Fault> {
    Ok(s.loaded
        .as_ref()
        .ok_or("errors.noExtension")?
        .info
        .api_version
        == 2)
}
fn narrow<T: TryFrom<u32>>(n: u32) -> Result<T, Fault> {
    T::try_from(n).map_err(|_| "errors.legacyRange".into())
}
fn runtime(s: &Session) -> Result<&Runtime, Fault> {
    s.loaded
        .as_ref()
        .and_then(|l| l.runtime.as_ref())
        .ok_or("errors.extensionRuntime".into())
}

pub fn encode(rt: &Runtime, request: Value) -> Result<Encoded, Fault> {
    let encoded: Encoded = serde_json::from_value(rt.call("encode", request)?).map_err(|e| {
        Fault::diagnostic("errors.extensionInvalid", format!("encode 返回值无效：{e}"))
    })?;
    if encoded.tx.is_empty()
        || encoded.tx.len() > MAX_BUFFER
        || !(1..=10_000).contains(&encoded.timeout_ms)
    {
        return Err("errors.invalidFrame".into());
    }
    Ok(encoded)
}

pub fn decode(rt: &Runtime, buffer: &[u8], context: &Value) -> Result<Decoded, Fault> {
    let decoded: Decoded =
        serde_json::from_value(rt.call("decode", json!({"buffer": buffer, "context": context}))?)
            .map_err(|e| {
            Fault::diagnostic("errors.extensionInvalid", format!("decode 返回值无效：{e}"))
        })?;
    match decoded.status.as_str() {
        "needMore" if decoded.consumed == 0 => (),
        "frame" | "discard" if decoded.consumed > 0 && decoded.consumed <= buffer.len() => (),
        _ => return Err("errors.extensionInvalid".into()),
    }
    Ok(decoded)
}

fn drain(
    rt: &Runtime,
    buffer: &mut Vec<u8>,
    context: &Value,
    last_error: &mut Option<Fault>,
) -> Result<Option<Value>, Fault> {
    while !buffer.is_empty() {
        let result = decode(rt, buffer, context)?;
        if result.status == "needMore" {
            return Ok(None);
        }
        buffer.drain(..result.consumed);
        if result.status == "discard" || !result.matched {
            if result.error.is_some() {
                *last_error = result.error;
            }
            continue;
        }
        if let Some(error) = result.error {
            return Err(error);
        }
        return Ok(Some(result.value));
    }
    Ok(None)
}

pub fn transfer<P: Read + Write + ?Sized>(
    rt: &Runtime,
    port: &mut P,
    buffer: &mut Vec<u8>,
    request: &Encoded,
) -> Result<Value, Fault> {
    // Preserve surplus bytes; the extension matches replies using request context.
    port.write_all(&request.tx)
        .map_err(|e| Fault::diagnostic("errors.sendFailed", format!("发送失败：{e}")))?;
    port.flush()
        .map_err(|e| Fault::diagnostic("errors.sendFailed", format!("发送失败：{e}")))?;
    if !request.expect_response {
        return Ok(Value::Null);
    }
    let start = Instant::now();
    let mut last_error = None;
    let mut chunk = [0u8; 256];
    while start.elapsed() < Duration::from_millis(request.timeout_ms) {
        if let Some(value) = drain(rt, buffer, &request.context, &mut last_error)? {
            return Ok(value);
        }
        match port.read(&mut chunk) {
            Ok(n) => {
                buffer.extend_from_slice(&chunk[..n]);
                if buffer.len() > MAX_BUFFER {
                    buffer.clear();
                    return Err("errors.invalidFrame".into());
                }
            }
            Err(e) if matches!(e.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock) => (),
            Err(e) => {
                return Err(Fault::diagnostic(
                    "errors.receiveFailed",
                    format!("接收失败：{e}"),
                ))
            }
        }
    }
    Err(last_error.unwrap_or_else(|| "errors.responseTimeout".into()))
}

pub fn execute(s: &mut Session, operation: &str, args: Value) -> Result<Value, Fault> {
    if s.port.is_none() {
        return Err("errors.notConnected".into());
    }
    let request = json!({"operation": operation, "args": args});
    let plan = runtime(s)?.call("plan", request.clone())?;
    let steps = if plan.is_null() {
        vec![json!({"kind":"request", "request":request})]
    } else {
        plan.as_array().ok_or("errors.invalidPlan")?.clone()
    };
    validate_plan(&steps)?;
    let mut value = Value::Null;
    for step in steps {
        match step["kind"].as_str() {
            Some("request") => {
                let encoded = encode(runtime(s)?, step["request"].clone())?;
                let rt = s.loaded.as_ref().unwrap().runtime.as_ref().unwrap();
                match transfer(
                    rt,
                    s.port.as_mut().unwrap().as_mut(),
                    &mut s.rx_buffer,
                    &encoded,
                ) {
                    Ok(next) => value = next,
                    Err(error) if error.is_timeout() && step["optional"].as_bool() == Some(true) => {
                        s.rx_buffer.clear();
                        if let Some(port) = s.port.as_mut() {
                            let _ = port.clear(serialport::ClearBuffer::All);
                        }
                    }
                    Err(error) => return Err(error),
                }
            }
            Some("delay") => {
                let ms = step["ms"].as_u64().ok_or("errors.invalidPlan")?;
                std::thread::sleep(Duration::from_millis(ms));
            }
            Some("baud") => {
                let baud = step["baud"]
                    .as_u64()
                    .filter(|n| *n > 0 && *n <= u32::MAX as u64)
                    .ok_or("errors.invalidBaud")? as u32;
                let name = s.port_name.clone().ok_or("errors.notConnected")?;
                bus::connect(s, &name, baud)?;
            }
            _ => return Err("errors.invalidPlan".into()),
        }
    }
    Ok(value)
}

fn validate_plan(steps: &[Value]) -> Result<(), Fault> {
    if steps.is_empty() || steps.len() > 64 {
        return Err("errors.invalidPlan".into());
    }
    let mut total = 0;
    for step in steps {
        match step["kind"].as_str() {
            Some("request") if step["request"].is_object() => (),
            Some("delay") => {
                let ms = step["ms"]
                    .as_u64()
                    .filter(|n| *n <= 10_000)
                    .ok_or("errors.invalidPlan")?;
                total += ms;
                if total > 10_000 {
                    return Err("errors.invalidPlan".into());
                }
            }
            Some("baud")
                if step["baud"]
                    .as_u64()
                    .is_some_and(|n| n > 0 && n <= u32::MAX as u64) =>
            {
                ()
            }
            _ => return Err("errors.invalidPlan".into()),
        }
    }
    Ok(())
}

pub fn ping(s: &mut Session, id: u32) -> Result<bool, Fault> {
    if !is_new(s)? {
        return bus::ping(s, narrow(id)?);
    }
    match execute(s, "ping", json!({"id":id})) {
        Ok(v) => Ok(v.as_bool().unwrap_or(true)),
        Err(e) if e.is_timeout() => Ok(false),
        Err(e) => Err(e),
    }
}
pub fn read_register(s: &mut Session, id: u32, address: u32) -> Result<f64, Fault> {
    if !is_new(s)? {
        return bus::read_register(s, narrow(id)?, narrow(address)?);
    }
    let register = s
        .loaded
        .as_ref()
        .unwrap()
        .info
        .registers
        .iter()
        .find(|r| r.address == address)
        .ok_or("errors.unsupportedOperation")?
        .clone();
    let value = execute(
        s,
        "readRegister",
        json!({"id":id,"address":address,"register":register}),
    )?;
    value
        .as_f64()
        .filter(|v| v.is_finite())
        .ok_or("errors.invalidValue".into())
}
pub fn write_register(s: &mut Session, id: u32, address: u32, value: f64) -> Result<(), Fault> {
    if !value.is_finite() {
        return Err("errors.invalidValue".into());
    }
    if !is_new(s)? {
        return bus::write_register(s, narrow(id)?, narrow(address)?, value);
    }
    let register = s
        .loaded
        .as_ref()
        .unwrap()
        .info
        .registers
        .iter()
        .find(|r| r.address == address)
        .ok_or("errors.unsupportedOperation")?
        .clone();
    if register.access != "rw" {
        return Err("errors.readOnly".into());
    }
    execute(
        s,
        "writeRegister",
        json!({"id":id,"address":address,"value":value,"register":register}),
    )
    .map(|_| ())
}
pub fn read_all(s: &mut Session, id: u32) -> Result<Vec<RegisterValue>, Fault> {
    if !is_new(s)? {
        return bus::read_all(s, narrow(id)?);
    }
    let addresses: Vec<u32> = s
        .loaded
        .as_ref()
        .unwrap()
        .info
        .registers
        .iter()
        .map(|r| r.address)
        .collect();
    Ok(addresses
        .into_iter()
        .map(|address| match read_register(s, id, address) {
            Ok(value) => RegisterValue {
                address,
                value: Some(value),
                error: None,
            },
            Err(error) => RegisterValue {
                address,
                value: None,
                error: Some(error),
            },
        })
        .collect())
}
pub fn parameter_rows(catalog: &[ViewRow], value: &Value) -> Result<Vec<ParameterRow>, Fault> {
    let returned = value.get("rows").and_then(Value::as_array).ok_or_else(|| {
        Fault::diagnostic(
            "errors.extensionInvalid",
            "readParameters 要返回 { rows: [...] }",
        )
    })?;
    let mut by_id = std::collections::HashMap::new();
    for item in returned {
        let Some(id) = item.get("id").and_then(Value::as_str) else {
            return Err(Fault::diagnostic(
                "errors.extensionInvalid",
                "参数行缺少 id",
            ));
        };
        by_id.insert(id.to_string(), item);
    }
    if catalog.is_empty() {
        return Ok(returned
            .iter()
            .filter_map(|item| item.get("id").and_then(Value::as_str).map(|id| {
                fill_row(
                    &ViewRow {
                        id: id.to_string(),
                        address: None,
                        name: item
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or(id)
                            .to_string(),
                        access: item
                            .get("access")
                            .and_then(Value::as_str)
                            .unwrap_or("r")
                            .to_string(),
                        unit: String::new(),
                        role: String::new(),
                        chart: false,
                        chart_default: true,
                        gauge: None,
                    },
                    Some(item),
                )
            }))
            .collect());
    }
    Ok(catalog
        .iter()
        .map(|row| fill_row(row, by_id.get(&row.id).copied()))
        .collect())
}

fn fill_row(row: &ViewRow, item: Option<&Value>) -> ParameterRow {
    let mut out = ParameterRow {
        id: row.id.clone(),
        name: row.name.clone(),
        access: if row.access.is_empty() {
            "r".into()
        } else {
            row.access.clone()
        },
        unit: row.unit.clone(),
        value: None,
        text: None,
        error: None,
    };
    let Some(item) = item else {
        return out;
    };
    if let Some(name) = item.get("name").and_then(Value::as_str) {
        if !name.is_empty() {
            out.name = name.to_string();
        }
    }
    if let Some(number) = item.get("value").and_then(Value::as_f64) {
        if number.is_finite() {
            out.value = Some(number);
        }
    }
    if let Some(text) = item.get("text").and_then(Value::as_str) {
        out.text = Some(text.to_string());
    }
    if let Some(unit) = item.get("unit").and_then(Value::as_str) {
        if !unit.is_empty() {
            out.unit = unit.to_string();
        }
    }
    out
}

pub fn read_parameters(s: &mut Session, id: u32) -> Result<Vec<ParameterRow>, Fault> {
    if !is_new(s)? {
        return Err("errors.unsupportedOperation".into());
    }
    let catalog = s.loaded.as_ref().unwrap().info.rows.clone();
    let value = execute(s, "readParameters", json!({ "id": id }))?;
    parameter_rows(&catalog, &value)
}

pub fn write_parameter(s: &mut Session, id: u32, row: &str, value: Value) -> Result<(), Fault> {
    if !is_new(s)? {
        return Err("errors.unsupportedOperation".into());
    }
    execute(
        s,
        "writeParameter",
        json!({ "id": id, "row": row, "value": value }),
    )
    .map(|_| ())
}

pub fn samples_from(catalog: &[ViewRow], value: &Value) -> Result<Vec<Sample>, Fault> {
    let returned = value.get("samples").and_then(Value::as_array).ok_or_else(|| {
        Fault::diagnostic("errors.extensionInvalid", "poll 要返回 { samples: [...] }")
    })?;
    let mut out = Vec::new();
    for item in returned {
        let id = item
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let Some(number) = item.get("value").and_then(Value::as_f64).filter(|n| n.is_finite()) else {
            continue;
        };
        let row = catalog.iter().find(|row| row.id == id);
        out.push(Sample {
            id: id.clone(),
            address: 0,
            role: row.map(|row| row.role.clone()).unwrap_or_default(),
            name: row
                .map(|row| row.name.clone())
                .filter(|name| !name.is_empty())
                .unwrap_or(id),
            value: number,
            unit: row.map(|row| row.unit.clone()).unwrap_or_default(),
        });
    }
    Ok(out)
}

pub fn poll(s: &mut Session, id: u32) -> Result<Vec<Sample>, Fault> {
    if !is_new(s)? {
        return bus::poll(s, narrow(id)?);
    }
    let catalog = s.loaded.as_ref().unwrap().info.rows.clone();
    let value = execute(s, "poll", json!({ "id": id }))?;
    samples_from(&catalog, &value)
}
pub fn run_action(
    s: &mut Session,
    id: u32,
    new_id: u32,
    action: String,
    position: f64,
    speed: f64,
    accel: f64,
    baud: u32,
) -> Result<ActionResult, Fault> {
    if !is_new(s)? {
        return bus::run_action(
            s,
            bus::ActionRequest {
                id: narrow(id)?,
                new_id: narrow(new_id)?,
                action,
                position,
                speed,
                accel,
                baud,
            },
        );
    }
    let old_baud = s.baud;
    execute(
        s,
        &action,
        json!({"id":id,"newId":new_id,"position":position,"speed":speed,"accel":accel,"baud":baud}),
    )?;
    Ok(ActionResult {
        message: "errors.actionDone".into(),
        switched_baud: if s.baud != old_baud {
            Some(s.baud)
        } else {
            None
        },
    })
}

/// Offline preview uses exactly the same runtime and stream decoder, without a port.
pub fn preview(source: &str, request: Value, chunks: Vec<Vec<u8>>) -> Result<Value, Fault> {
    let info = extension::load_info(source)?;
    if info.api_version != 2 {
        return Err("errors.unsupportedOperation".into());
    }
    let rt = Runtime::new(source)?;
    let plan = rt.call("plan", request.clone())?;
    let steps = if plan.is_null() {
        vec![json!({"kind":"request","request":request})]
    } else {
        plan.as_array().ok_or("errors.invalidPlan")?.clone()
    };
    validate_plan(&steps)?;
    let mut previews = Vec::new();
    let mut encoded = None;
    for step in steps {
        if step["kind"] == "request" {
            let frame = encode(&rt, step["request"].clone())?;
            if encoded.is_none() {
                encoded = Some(serde_json::to_value(&frame).unwrap());
            }
            previews.push(json!({"kind":"request","encoded":frame}));
        } else {
            previews.push(step);
        }
    }
    let encoded: Encoded = serde_json::from_value(encoded.ok_or("errors.invalidPlan")?)
        .map_err(|e| Fault::diagnostic("errors.internal", e))?;
    let mut buffer = Vec::new();
    let mut results = Vec::new();
    for chunk in chunks {
        buffer.extend(chunk);
        if buffer.len() > MAX_BUFFER {
            return Err("errors.invalidFrame".into());
        }
        while !buffer.is_empty() {
            let result = decode(&rt, &buffer, &encoded.context)?;
            let more = result.status == "needMore";
            buffer.drain(..result.consumed);
            results.push(serde_json::to_value(result).unwrap());
            if more {
                break;
            }
        }
    }
    Ok(json!({"encoded":encoded,"plan":plan,"steps":previews,"results":results,"remaining":buffer}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;
    const SOURCE: &str = include_str!("../../tests/fixtures/custom-extension.js");
    fn fixture() -> Value {
        serde_json::from_str(include_str!("../../tests/fixtures/custom-wire.json")).unwrap()
    }
    fn bytes(v: &Value) -> Vec<u8> {
        serde_json::from_value(v.clone()).unwrap()
    }
    struct Wire {
        chunks: VecDeque<Vec<u8>>,
        sent: Vec<u8>,
    }
    impl Read for Wire {
        fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
            if let Some(mut chunk) = self.chunks.pop_front() {
                let n = chunk.len().min(out.len());
                out[..n].copy_from_slice(&chunk[..n]);
                if n < chunk.len() {
                    chunk.drain(..n);
                    self.chunks.push_front(chunk);
                }
                Ok(n)
            } else {
                Err(std::io::Error::from(ErrorKind::TimedOut))
            }
        }
    }
    impl Write for Wire {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            self.sent.extend(b);
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    #[test]
    fn boa_compiles_generated_custom_protocol_and_handles_streams() {
        let data = fixture();
        let rx = bytes(&data["rx"]);
        let rt = Runtime::new(SOURCE).unwrap();
        let encoded = encode(&rt, data["request"].clone()).unwrap();
        assert_eq!(encoded.tx, bytes(&data["tx"]));
        let mut noise = vec![0, 99];
        noise.extend(&rx[..4]);
        let mut rest = rx[4..].to_vec();
        rest.extend(&rx);
        let mut wire = Wire {
            chunks: VecDeque::from([noise, rest]),
            sent: vec![],
        };
        let mut buffer = vec![];
        assert_eq!(
            transfer(&rt, &mut wire, &mut buffer, &encoded).unwrap(),
            data["value"]
        );
        assert_eq!(buffer, rx);
        assert_eq!(wire.sent, encoded.tx);
        assert_eq!(
            drain(&rt, &mut buffer, &encoded.context, &mut None).unwrap(),
            Some(data["value"].clone())
        );
        assert!(buffer.is_empty());
    }
    #[test]
    fn invalid_checksum_and_missing_ack_never_succeed() {
        let data = fixture();
        let rt = Runtime::new(SOURCE).unwrap();
        let mut encoded = encode(&rt, data["request"].clone()).unwrap();
        encoded.timeout_ms = 10;
        let mut rx = bytes(&data["rx"]);
        let i = rx.len() - 2;
        rx[i] ^= 1;
        let mut wire = Wire {
            chunks: VecDeque::from([rx]),
            sent: vec![],
        };
        assert!(transfer(&rt, &mut wire, &mut vec![], &encoded)
            .unwrap_err()
            .code
            .eq("project.checksumMismatch"));
        assert!(transfer(&rt, &mut wire, &mut vec![], &encoded)
            .unwrap_err()
            .is_timeout());
        encoded.expect_response = false;
        assert!(transfer(&rt, &mut wire, &mut vec![], &encoded)
            .unwrap()
            .is_null());
    }
    #[test]
    fn offline_preview_retains_partial_frames_and_matches_physical_codec() {
        let data = fixture();
        let rx = bytes(&data["rx"]);
        let result = preview(
            SOURCE,
            data["request"].clone(),
            vec![rx[..3].to_vec(), rx[3..].to_vec()],
        )
        .unwrap();
        assert_eq!(result["results"][0]["status"], "needMore");
        assert_eq!(result["results"][1]["value"], data["value"]);
        assert_eq!(result["remaining"], json!([]));
    }
    #[test]
    fn custom_errors_and_non_advancing_decoders_are_rejected() {
        let rt=Runtime::new("globalThis.Extension={encode(){throw Error('user checksum error')},decode(){return {status:'frame',consumed:0}}}").unwrap();
        assert!(encode(&rt, json!({}))
            .unwrap_err()
            .detail
            .as_deref()
            .unwrap_or("")
            .contains("user checksum error"));
        assert!(decode(&rt, &[1], &Value::Null)
            .unwrap_err()
            .code
            .eq("errors.extensionInvalid"));
    }
    #[test]
    fn api_two_metadata_keeps_wide_action_addresses() {
        let source = SOURCE.replace("\"address\":0", "\"address\":70000");
        let info = extension::load_info(&source).unwrap();
        assert_eq!(info.registers[0].address, 70000);
        assert_eq!(info.operations.move_to.unwrap().address, 70000);
    }
    #[test]
    fn runtime_limits_stop_unbounded_user_loops() {
        let rt =
            Runtime::new("globalThis.Extension={encode(){while(true){}},decode(){}};").unwrap();
        assert!(rt.call("encode", Value::Null).is_err());
        assert!(extension::load_info("while(true){}").is_err());
    }
    #[test]
    fn parameter_rows_keep_catalog_order_and_text() {
        let catalog = vec![
            ViewRow {
                id: "centerOffset".into(),
                address: Some(0x13),
                name: "中位偏移".into(),
                access: "rw".into(),
                unit: "°".into(),
                role: String::new(),
                chart: false,
                chart_default: true,
                gauge: None,
            },
            ViewRow {
                id: "product".into(),
                address: None,
                name: "产品信息".into(),
                access: "r".into(),
                unit: String::new(),
                role: String::new(),
                chart: false,
                chart_default: true,
                gauge: None,
            },
        ];
        let rows = parameter_rows(
            &catalog,
            &json!({"rows":[
                {"id":"product","text":"CG090A"},
                {"id":"centerOffset","value":-97.6}
            ]}),
        )
        .unwrap();
        assert_eq!(rows[0].id, "centerOffset");
        assert_eq!(rows[0].value, Some(-97.6));
        assert_eq!(rows[0].unit, "°");
        assert_eq!(rows[1].text.as_deref(), Some("CG090A"));
        assert!(parameter_rows(&catalog, &json!({})).is_err());
    }

    #[test]
    fn unsupported_versions_are_not_routed_to_legacy() {
        let source = SOURCE.replace("\"apiVersion\":2", "\"apiVersion\":99");
        // Generated metadata is constructed by the shared runtime.
        let source = source.replace("apiVersion:2", "apiVersion:99");
        assert!(extension::load_info(&source)
            .unwrap_err()
            .code
            .eq("errors.extensionInvalid"));
    }

    struct Port(Wire);
    impl Read for Port {
        fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
            self.0.read(b)
        }
    }
    impl Write for Port {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            self.0.write(b)
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    impl serialport::SerialPort for Port {
        fn name(&self) -> Option<String> {
            Some("mock".into())
        }
        fn baud_rate(&self) -> serialport::Result<u32> {
            Ok(115200)
        }
        fn data_bits(&self) -> serialport::Result<serialport::DataBits> {
            Ok(serialport::DataBits::Eight)
        }
        fn flow_control(&self) -> serialport::Result<serialport::FlowControl> {
            Ok(serialport::FlowControl::None)
        }
        fn parity(&self) -> serialport::Result<serialport::Parity> {
            Ok(serialport::Parity::None)
        }
        fn stop_bits(&self) -> serialport::Result<serialport::StopBits> {
            Ok(serialport::StopBits::One)
        }
        fn timeout(&self) -> Duration {
            Duration::from_millis(1)
        }
        fn set_baud_rate(&mut self, _: u32) -> serialport::Result<()> {
            Ok(())
        }
        fn set_data_bits(&mut self, _: serialport::DataBits) -> serialport::Result<()> {
            Ok(())
        }
        fn set_flow_control(&mut self, _: serialport::FlowControl) -> serialport::Result<()> {
            Ok(())
        }
        fn set_parity(&mut self, _: serialport::Parity) -> serialport::Result<()> {
            Ok(())
        }
        fn set_stop_bits(&mut self, _: serialport::StopBits) -> serialport::Result<()> {
            Ok(())
        }
        fn set_timeout(&mut self, _: Duration) -> serialport::Result<()> {
            Ok(())
        }
        fn write_request_to_send(&mut self, _: bool) -> serialport::Result<()> {
            Ok(())
        }
        fn write_data_terminal_ready(&mut self, _: bool) -> serialport::Result<()> {
            Ok(())
        }
        fn read_clear_to_send(&mut self) -> serialport::Result<bool> {
            Ok(true)
        }
        fn read_data_set_ready(&mut self) -> serialport::Result<bool> {
            Ok(true)
        }
        fn read_ring_indicator(&mut self) -> serialport::Result<bool> {
            Ok(false)
        }
        fn read_carrier_detect(&mut self) -> serialport::Result<bool> {
            Ok(true)
        }
        fn bytes_to_read(&self) -> serialport::Result<u32> {
            Ok(0)
        }
        fn bytes_to_write(&self) -> serialport::Result<u32> {
            Ok(0)
        }
        fn clear(&self, _: serialport::ClearBuffer) -> serialport::Result<()> {
            panic!("API 2 must not clear buffered serial data")
        }
        fn try_clone(&self) -> serialport::Result<Box<dyn serialport::SerialPort>> {
            Err(serialport::Error::new(
                serialport::ErrorKind::Unknown,
                "unsupported",
            ))
        }
        fn set_break(&self) -> serialport::Result<()> {
            Ok(())
        }
        fn clear_break(&self) -> serialport::Result<()> {
            Ok(())
        }
    }
    #[test]
    fn session_dispatches_ping_read_write_and_multistep_action_to_extension() {
        let responder = Runtime::new(&SOURCE.replace(
            "\"tx\":{\"header\":\"E1 09\"",
            "\"tx\":{\"header\":\"E2 0A\"",
        ))
        .unwrap();
        let ping_rx = encode(&responder, json!({"operation":"ping","args":{"id":1}}))
            .unwrap()
            .tx;
        let ack = encode(
            &responder,
            json!({"operation":"writeRegister","args":{"id":1,"address":0,"value":0}}),
        )
        .unwrap()
        .tx;
        let mut s = Session::new();
        let source=format!("{SOURCE}\nglobalThis.Extension.plan=function(r){{ if(r.operation!=='move')return null;return [{{kind:'request',request:{{operation:'writeRegister',args:{{id:r.args.id,address:0,value:r.args.position}}}}}},{{kind:'delay',ms:1}},{{kind:'request',request:{{operation:'writeRegister',args:{{id:r.args.id,address:0,value:0}}}}}}]; }};");
        bus::install_extension(&mut s, &source, "local://test").unwrap();
        s.port = Some(Box::new(Port(Wire {
            chunks: VecDeque::from([
                ping_rx,
                bytes(&fixture()["rx"]),
                ack.clone(),
                ack.clone(),
                ack,
            ]),
            sent: vec![],
        })));
        assert!(ping(&mut s, 1).unwrap());
        assert_eq!(read_register(&mut s, 1, 0).unwrap(), 4660.0);
        write_register(&mut s, 1, 0, 12.0).unwrap();
        assert!(run_action(&mut s, 1, 2, "move".into(), 100.0, 0.0, 0.0, 115200).is_ok());
        assert!(validate_plan(&[json!({"kind":"delay","ms":u64::MAX})]).is_err());
    }

    #[test]
    fn read_parameters_uses_extension_plan_and_keeps_row_order() {
        let source = r#"
globalThis.Extension = class Extension {
  getInfo() {
    return { apiVersion: 2, id: "row-demo", name: "Row", description: "d", version: "1", baudrates: [115200], defaultBaud: 115200, broadcastId: 9, protocol: { family: "script" }, motion: { min: 0, max: 10, center: 0 }, registers: [], rows: [
      { id: "centerOffset", name: "中位偏移", access: "rw", unit: "°" },
      { id: "product", name: "产品信息", access: "r", unit: "" }
    ] };
  }
  plan() { return [{ kind: "request", request: { operation: "readParameters", args: { final: true } } }]; }
  encode(request) { return { tx: [1], expectResponse: true, timeoutMs: 50, context: { final: !!(request.args && request.args.final) } }; }
  decode(input) { return { status: "frame", consumed: input.buffer.length, value: { rows: [{ id: "product", text: "CG090A" }, { id: "centerOffset", value: -97.6 }] } }; }
};
"#;
        let mut session = Session::new();
        bus::install_extension(&mut session, source, "local://rows").unwrap();
        session.port = Some(Box::new(Port(Wire {
            chunks: VecDeque::from([vec![7]]),
            sent: vec![],
        })));
        let rows = read_parameters(&mut session, 1).unwrap();
        assert_eq!(rows[0].id, "centerOffset");
        assert_eq!(rows[0].value, Some(-97.6));
        assert_eq!(rows[1].text.as_deref(), Some("CG090A"));
    }
}
