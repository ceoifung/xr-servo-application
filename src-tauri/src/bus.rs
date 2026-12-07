use crate::error::Fault;
use std::io::{ErrorKind, Read, Write};
use std::time::{Duration, Instant};

use serialport::{ClearBuffer, SerialPort};

use crate::extension;
use crate::model::*;
use crate::protocol::{self, FrameError};

const READ_TIMEOUT: Duration = Duration::from_millis(40);
const PING_TIMEOUT: Duration = Duration::from_millis(25);

pub struct Loaded {
    pub runtime: Option<extension::Runtime>,
    pub source: String,
    pub info: ExtensionInfo,
    #[allow(dead_code)]
    pub base_url: String,
}

pub struct Session {
    pub port_name: Option<String>,
    pub baud: u32,
    pub(crate) port: Option<Box<dyn SerialPort>>,
    pub(crate) rx_buffer: Vec<u8>,
    pub loaded: Option<Loaded>,
}

impl Session {
    pub fn new() -> Self {
        Self {
            port_name: None,
            baud: 115200,
            port: None,
            rx_buffer: Vec::new(),
            loaded: None,
        }
    }
}

impl Default for Session {
    fn default() -> Self {
        Self::new()
    }
}

pub fn fetch_text(url: &str) -> Result<String, Fault> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| Fault::diagnostic("errors.internal", err))?;
    let response = client
        .get(url)
        .send()
        .map_err(|err| Fault::diagnostic("errors.network", format!("无法访问 {url}：{err}")))?;
    if !response.status().is_success() {
        return Err(Fault::diagnostic(
            "errors.network",
            format!("下载失败 {url}：HTTP {}", response.status()),
        ));
    }
    response
        .text()
        .map_err(|err| Fault::diagnostic("errors.internal", err))
}

pub fn load_extension(session: &mut Session, url: &str) -> Result<ExtensionInfo, Fault> {
    let source = fetch_text(url)?;
    install_extension(session, &source, url)
}

pub fn install_extension(
    session: &mut Session,
    source: &str,
    url: &str,
) -> Result<ExtensionInfo, Fault> {
    let mut info = extension::load_info(source)?;
    if !info.cover.is_empty() && !info.cover.starts_with("http") && !info.cover.starts_with("data:")
    {
        info.cover = join_url(url, &info.cover);
    }
    session.loaded = Some(Loaded {
        runtime: if info.api_version == 2 {
            Some(extension::Runtime::new(source)?)
        } else {
            None
        },
        source: source.to_string(),
        info: info.clone(),
        base_url: url.to_string(),
    });
    session.rx_buffer.clear();
    Ok(info)
}

fn join_url(file_url: &str, relative: &str) -> String {
    match file_url.rfind('/') {
        Some(index) => format!(
            "{}/{}",
            &file_url[..index],
            relative.trim_start_matches('/')
        ),
        None => relative.to_string(),
    }
}

pub fn list_ports() -> Result<Vec<String>, Fault> {
    let ports =
        serialport::available_ports().map_err(|err| Fault::diagnostic("errors.internal", err))?;
    Ok(ports.into_iter().map(|port| port.port_name).collect())
}

pub fn connect(session: &mut Session, name: &str, baud: u32) -> Result<(), Fault> {
    let settings = session
        .loaded
        .as_ref()
        .map(|l| l.info.serial.clone())
        .unwrap_or_default();
    let port = serialport::new(name, baud)
        .data_bits(match settings.data_bits {
            5 => serialport::DataBits::Five,
            6 => serialport::DataBits::Six,
            7 => serialport::DataBits::Seven,
            _ => serialport::DataBits::Eight,
        })
        .stop_bits(if settings.stop_bits == 2 {
            serialport::StopBits::Two
        } else {
            serialport::StopBits::One
        })
        .parity(match settings.parity.as_str() {
            "odd" => serialport::Parity::Odd,
            "even" => serialport::Parity::Even,
            _ => serialport::Parity::None,
        })
        .timeout(Duration::from_millis(5))
        .open()
        .map_err(|err| Fault::diagnostic("errors.connect", format!("打开 {name} 失败：{err}")))?;
    session.port = Some(port);
    session.rx_buffer.clear();
    session.port_name = Some(name.to_string());
    session.baud = baud;
    Ok(())
}

pub fn disconnect(session: &mut Session) {
    session.port = None;
    session.rx_buffer.clear();
    session.port_name = None;
}

pub fn set_port_baud(session: &mut Session, baud: u32) -> Result<(), Fault> {
    if baud == 0 {
        return Err("errors.invalidBaud".into());
    }
    let port = session.port.as_mut().ok_or("errors.notConnected")?;
    port.set_baud_rate(baud)
        .map_err(|err| Fault::diagnostic("errors.invalidBaud", format!("切换波特率失败：{err}")))?;
    session.baud = baud;
    session.rx_buffer.clear();
    let _ = port.clear(ClearBuffer::All);
    Ok(())
}

pub fn ping(session: &mut Session, id: u8) -> Result<bool, Fault> {
    let info = loaded(session)?;
    if info.protocol.family == "custom" {
        return Err("errors.unsupportedOperation".into());
    }
    let packet = if info.protocol.family == "rc" {
        protocol::build_ruicheng(id, 0x02, &[])
    } else {
        protocol::build_instruction(&info.protocol, id, 1, &[]).map_err(show)?
    };
    match transfer(session, &packet, true, PING_TIMEOUT) {
        Ok(reply) => Ok(reply.error & 0x7F == 0),
        Err(message) if message.is_timeout() => Ok(false),
        Err(message) => Err(message),
    }
}

pub fn read_register(session: &mut Session, id: u8, address: u16) -> Result<f64, Fault> {
    let info = loaded(session)?;
    let register = protocol::register_by_address(&info, address).map_err(show)?;
    let endian = info.protocol.endian.clone();
    let family = info.protocol.family.clone();
    let signed = register.signed;
    let sign_bit = register.sign_bit;
    let scale = register.scale;
    let size = register.size;
    let bytes = read_bytes(session, id, address, size, &family)?;
    protocol::decode_number(&bytes, signed, sign_bit, &endian, scale).map_err(show)
}

fn read_bytes(
    session: &mut Session,
    id: u8,
    address: u16,
    size: u8,
    family: &str,
) -> Result<Vec<u8>, Fault> {
    if family == "custom" {
        let source = session.loaded.as_ref().unwrap().source.clone();
        let args = serde_json::json!({ "id": id, "address": address, "size": size });
        let recipe = extension::call_recipe(&source, "readRegister", &args.to_string())?
            .ok_or_else(|| Fault::from("errors.unsupportedOperation"))?;
        if let Some(transfer) = recipe.transfer {
            let reply = transfer_raw(
                session,
                &transfer.tx,
                transfer.expect_response,
                READ_TIMEOUT,
            )?;
            return Ok(reply.params);
        }
        return Err("errors.extensionInvalid".into());
    }
    let info = loaded(session)?;
    if info.protocol.family == "rc" {
        let packet = protocol::build_ruicheng(id, address as u8, &[]);
        let reply = transfer(session, &packet, true, READ_TIMEOUT)?;
        if reply.error != 0 {
            return Err(Fault::diagnostic(
                "errors.readFailed",
                format!("地址 {address} 读取失败"),
            ));
        }
        if reply.params.len() < size as usize {
            return Err(Fault::diagnostic(
                "errors.readFailed",
                format!("地址 {address} 回读长度不足"),
            ));
        }
        return Ok(reply.params[..size as usize].to_vec());
    }
    let params = protocol::read_params(&info.protocol, address, size);
    let packet = protocol::build_instruction(&info.protocol, id, 2, &params).map_err(show)?;
    let reply = transfer(session, &packet, true, READ_TIMEOUT)?;
    if reply.params.len() < size as usize {
        return Err(Fault::diagnostic(
            "errors.readFailed",
            format!("地址 {address} 回读长度不足"),
        ));
    }
    Ok(reply.params[..size as usize].to_vec())
}

pub fn write_register(
    session: &mut Session,
    id: u8,
    address: u16,
    display: f64,
) -> Result<(), Fault> {
    let info = loaded(session)?;
    let register = protocol::register_by_address(&info, address).map_err(show)?;
    if register.access != "rw" {
        return Err(Fault::diagnostic(
            "errors.readOnly",
            format!("{} 是只读参数", register.name),
        ));
    }
    let data = protocol::encode_number(
        display,
        register.size,
        register.signed,
        &info.protocol.endian,
        register.scale,
    )
    .map_err(show)?;
    write_bytes(session, id, address.into(), &data)
}

fn write_bytes(session: &mut Session, id: u8, address: u32, data: &[u8]) -> Result<(), Fault> {
    let info = loaded(session)?;
    if info.protocol.family == "custom" {
        let source = session.loaded.as_ref().unwrap().source.clone();
        let args = serde_json::json!({ "id": id, "address": address, "data": data });
        let recipe = extension::call_recipe(&source, "writeRegister", &args.to_string())?
            .ok_or_else(|| Fault::from("errors.unsupportedOperation"))?;
        return execute_recipe(session, id, &recipe, 0.0);
    }
    if info.protocol.family == "rc" {
        let address = u8::try_from(address).map_err(|_| "errors.legacyRange")?;
        let packet = protocol::build_ruicheng(id, address, data);
        let expect = id < 254;
        return match transfer(session, &packet, expect, READ_TIMEOUT) {
            Ok(reply) if reply.error != 0 => Err(Fault::diagnostic(
                "errors.writeFailed",
                format!("地址 {address} 写入失败"),
            )),
            Ok(_) => Ok(()),
            Err(message) if message.is_timeout() => Ok(()),
            Err(message) => Err(message),
        };
    }
    let address = u16::try_from(address).map_err(|_| "errors.legacyRange")?;
    if info.protocol.family != "v2" && address > 255 {
        return Err("errors.legacyRange".into());
    }
    let params = protocol::write_params(&info.protocol, address, data);
    let packet = protocol::build_instruction(&info.protocol, id, 3, &params).map_err(show)?;
    let expect = id < 254;
    transfer(session, &packet, expect, READ_TIMEOUT).map(|_| ())
}

pub fn read_all(session: &mut Session, id: u8) -> Result<Vec<RegisterValue>, Fault> {
    let addresses: Vec<u32> = loaded(session)?
        .registers
        .iter()
        .map(|item| item.address)
        .collect();
    let mut values = Vec::new();
    for address in addresses {
        match read_register(session, id, address as u16) {
            Ok(value) => values.push(RegisterValue {
                address,
                value: Some(value),
                error: None,
            }),
            Err(error) => values.push(RegisterValue {
                address,
                value: None,
                error: Some(error),
            }),
        }
    }
    Ok(values)
}

pub fn poll(session: &mut Session, id: u8) -> Result<Vec<Sample>, Fault> {
    let specs: Vec<(u32, String, String, String)> =
        protocol::telemetry_registers(&loaded(session)?)
            .into_iter()
            .map(|item| {
                (
                    item.address,
                    item.role.clone(),
                    item.name.clone(),
                    item.unit.clone(),
                )
            })
            .collect();
    let mut samples = Vec::new();
    for (address, role, name, unit) in specs {
        if let Ok(value) = read_register(session, id, address as u16) {
            samples.push(Sample {
                id: String::new(),
                address,
                role,
                name,
                value,
                unit,
            });
        }
    }
    Ok(samples)
}

pub struct ActionRequest {
    pub id: u8,
    pub action: String,
    pub position: f64,
    pub speed: f64,
    pub accel: f64,
    pub baud: u32,
    pub new_id: u8,
}

pub fn run_action(session: &mut Session, request: ActionRequest) -> Result<ActionResult, Fault> {
    let action = request.action.clone();
    if action.starts_with("extra:") {
        let id = action.trim_start_matches("extra:");
        let extra = loaded(session)?
            .extra_actions
            .iter()
            .find(|item| item.id == id)
            .cloned()
            .ok_or_else(|| {
                Fault::diagnostic("errors.unsupportedOperation", format!("没有动作 {id}"))
            })?;
        for write in extra.writes {
            apply_write(
                session,
                request.id,
                request.new_id,
                request.position,
                &write,
            )?;
        }
        return Ok(ActionResult {
            message: Fault::diagnostic("errors.actionDone", format!("已执行{}", extra.label)),
            switched_baud: None,
        });
    }

    match action.as_str() {
        "move" => {
            let (address, data) = {
                let info = loaded(session)?;
                protocol::encode_move(&info, request.position, request.speed, request.accel)
                    .map_err(show)?
            };
            write_bytes(session, request.id, address, &data)?;
            Ok(plain("errors.commandSent"))
        }
        "torqueOn" | "torqueOff" | "setCenter" | "unlockEprom" | "lockEprom" | "factoryReset" => {
            let write = operation_write(session, &action)?;
            apply_write(
                session,
                request.id,
                request.new_id,
                request.position,
                &write,
            )?;
            Ok(plain("errors.commandSent"))
        }
        "setId" => set_id(session, &request),
        "setBaud" => set_baud(session, &request),
        other => call_custom(session, other, &request),
    }
}

fn operation_write(session: &Session, action: &str) -> Result<ByteWrite, Fault> {
    let ops = &loaded_ref(session)?.operations;
    let write = match action {
        "torqueOn" => ops.torque_on.clone(),
        "torqueOff" => ops.torque_off.clone(),
        "setCenter" => ops.set_center.clone(),
        "unlockEprom" => ops.unlock_eprom.clone(),
        "lockEprom" => ops.lock_eprom.clone(),
        "factoryReset" => ops.factory_reset.clone(),
        _ => None,
    };
    write.ok_or_else(|| {
        Fault::diagnostic(
            "errors.unsupportedOperation",
            format!("这个型号没有{action}"),
        )
    })
}

fn set_id(session: &mut Session, request: &ActionRequest) -> Result<ActionResult, Fault> {
    let op = loaded(session)?
        .operations
        .set_id
        .clone()
        .ok_or_else(|| Fault::from("errors.unsupportedOperation"))?;
    if op.unlock {
        let unlock = operation_write(session, "unlockEprom")?;
        apply_write(
            session,
            request.id,
            request.new_id,
            request.position,
            &unlock,
        )?;
    }
    let endian = loaded(session)?.protocol.endian.clone();
    let data = protocol::encode_number(request.new_id as f64, op.size, false, &endian, 1.0)
        .map_err(show)?;
    write_bytes(session, request.id, op.address, &data)?;
    for follow in &op.follow {
        apply_write(
            session,
            request.id,
            request.new_id,
            request.position,
            follow,
        )?;
    }
    if op.relock == "new" || op.relock == "same" {
        let lock_id = if op.relock == "new" {
            request.new_id
        } else {
            request.id
        };
        let lock = operation_write(session, "lockEprom")?;
        apply_write(session, lock_id, request.new_id, request.position, &lock)?;
    }
    Ok(plain("errors.idWritten"))
}

fn set_baud(session: &mut Session, request: &ActionRequest) -> Result<ActionResult, Fault> {
    let op = loaded(session)?
        .operations
        .set_baud
        .clone()
        .ok_or_else(|| Fault::from("errors.unsupportedOperation"))?;
    if op.unlock {
        let unlock = operation_write(session, "unlockEprom")?;
        apply_write(
            session,
            request.id,
            request.new_id,
            request.position,
            &unlock,
        )?;
    }
    let encoded = encode_baud(session, &op, request.baud)?;
    write_bytes(session, request.id, op.address, &encoded)?;
    let mut switched = None;
    if op.apply == "switch" {
        let name = session.port_name.clone().ok_or("errors.notConnected")?;
        connect(session, &name, request.baud)?;
        switched = Some(request.baud);
    }
    for follow in &op.follow {
        apply_write(
            session,
            request.id,
            request.new_id,
            request.position,
            follow,
        )?;
    }
    if op.unlock {
        let lock = operation_write(session, "lockEprom")?;
        apply_write(session, request.id, request.new_id, request.position, &lock)?;
    }
    let message = if op.apply == "reboot" {
        Fault::from("errors.baudReboot")
    } else if op.apply == "switch" {
        Fault::from("errors.baudSwitched")
    } else {
        Fault::from("errors.baudWritten")
    };
    Ok(ActionResult {
        message,
        switched_baud: switched,
    })
}

fn encode_baud(session: &Session, op: &BaudOp, baud: u32) -> Result<Vec<u8>, Fault> {
    let info = loaded_ref(session)?;
    let raw = match op.encode.as_str() {
        "div100" => (baud / 100) as f64,
        "raw" => baud as f64,
        "index" => {
            let index = info
                .baudrates
                .iter()
                .position(|item| *item == baud)
                .ok_or("errors.invalidBaud")? as i32;
            (index + op.index_base) as f64
        }
        "map" => op
            .map
            .get(&baud.to_string())
            .and_then(|value| value.as_u64())
            .ok_or("errors.invalidBaud")? as f64,
        other => {
            return Err(Fault::diagnostic(
                "errors.invalidBaud",
                format!("未知波特率编码 {other}"),
            ))
        }
    };
    protocol::encode_number(raw, op.size, false, &info.protocol.endian, 1.0).map_err(show)
}

fn apply_write(
    session: &mut Session,
    current_id: u8,
    new_id: u8,
    position: f64,
    write: &ByteWrite,
) -> Result<(), Fault> {
    let target = match write.id.as_str() {
        "broadcast" => loaded_ref(session)?.broadcast_id as u8,
        "new" => new_id,
        other => other.parse::<u8>().unwrap_or(current_id),
    };
    let data = if write.from == "position" {
        let endian = loaded(session)?.protocol.endian.clone();
        protocol::encode_number(position, write.size, write.signed, &endian, 1.0).map_err(show)?
    } else {
        write.data.clone()
    };
    write_bytes(session, target, write.address, &data)?;
    for follow in &write.follow {
        apply_write(session, current_id, new_id, position, follow)?;
    }
    Ok(())
}

fn call_custom(
    session: &mut Session,
    method: &str,
    request: &ActionRequest,
) -> Result<ActionResult, Fault> {
    let source = session
        .loaded
        .as_ref()
        .ok_or("errors.noExtension")?
        .source
        .clone();
    let args = serde_json::json!({
        "id": request.id,
        "position": request.position,
        "speed": request.speed,
        "accel": request.accel,
        "baud": request.baud,
        "newId": request.new_id,
    });
    let recipe = extension::call_recipe(&source, method, &args.to_string())?.ok_or_else(|| {
        Fault::diagnostic(
            "errors.unsupportedOperation",
            format!("扩展没有实现 {method}"),
        )
    })?;
    execute_recipe(session, request.id, &recipe, request.position)?;
    Ok(plain("errors.commandSent"))
}

fn execute_recipe(
    session: &mut Session,
    id: u8,
    recipe: &JsRecipe,
    position: f64,
) -> Result<(), Fault> {
    for write in &recipe.writes {
        apply_write(session, id, id, position, write)?;
    }
    if let Some(transfer) = &recipe.transfer {
        transfer_raw(
            session,
            &transfer.tx,
            transfer.expect_response,
            READ_TIMEOUT,
        )?;
    }
    Ok(())
}

fn transfer(
    session: &mut Session,
    packet: &[u8],
    expect_response: bool,
    timeout: Duration,
) -> Result<protocol::Reply, Fault> {
    let info_protocol = loaded(session)?.protocol.clone();
    let port = session.port.as_mut().ok_or("errors.notConnected")?;
    let _ = port.clear(ClearBuffer::All);
    port.write_all(packet)
        .map_err(|err| Fault::diagnostic("errors.sendFailed", format!("发送失败：{err}")))?;
    port.flush().ok();
    if !expect_response {
        return Ok(protocol::Reply {
            id: packet.get(2).copied().unwrap_or(0),
            error: 0,
            params: Vec::new(),
        });
    }
    let buffer = read_until(port, timeout, |buf| {
        protocol::parse_reply(&info_protocol, buf).is_some()
    })?;
    protocol::parse_reply(&info_protocol, &buffer)
        .map(|(reply, _)| reply)
        .ok_or_else(|| Fault::from("errors.invalidFrame"))
}

fn transfer_raw(
    session: &mut Session,
    packet: &[u8],
    expect_response: bool,
    timeout: Duration,
) -> Result<protocol::Reply, Fault> {
    let protocol = loaded(session)?.protocol.clone();
    let port = session.port.as_mut().ok_or("errors.notConnected")?;
    let _ = port.clear(ClearBuffer::All);
    port.write_all(packet)
        .map_err(|err| Fault::diagnostic("errors.sendFailed", format!("发送失败：{err}")))?;
    if !expect_response {
        return Ok(protocol::Reply {
            id: 0,
            error: 0,
            params: Vec::new(),
        });
    }
    let buffer = read_until(port, timeout, |buf| {
        protocol::parse_reply(&protocol, buf).is_some()
    })?;
    protocol::parse_reply(&protocol, &buffer)
        .map(|(reply, _)| reply)
        .ok_or_else(|| Fault::from("errors.invalidFrame"))
}

fn read_until(
    port: &mut Box<dyn SerialPort>,
    timeout: Duration,
    done: impl Fn(&[u8]) -> bool,
) -> Result<Vec<u8>, Fault> {
    let start = Instant::now();
    let mut buffer = Vec::new();
    let mut temp = [0u8; 64];
    while start.elapsed() < timeout {
        match port.read(&mut temp) {
            Ok(0) => continue,
            Ok(size) => {
                buffer.extend_from_slice(&temp[..size]);
                if done(&buffer) {
                    return Ok(buffer);
                }
            }
            Err(err) if err.kind() == ErrorKind::TimedOut => continue,
            Err(err) => {
                return Err(Fault::diagnostic(
                    "errors.receiveFailed",
                    format!("接收失败：{err}"),
                ))
            }
        }
    }
    Err("errors.responseTimeout".into())
}

fn loaded(session: &mut Session) -> Result<ExtensionInfo, Fault> {
    session
        .loaded
        .as_ref()
        .map(|item| item.info.clone())
        .ok_or_else(|| Fault::from("errors.noExtension"))
}

fn loaded_ref(session: &Session) -> Result<&ExtensionInfo, Fault> {
    session
        .loaded
        .as_ref()
        .map(|item| &item.info)
        .ok_or_else(|| Fault::from("errors.noExtension"))
}

fn show(err: FrameError) -> Fault {
    err.0
}

fn plain(message: &str) -> ActionResult {
    ActionResult {
        message: Fault::from(message),
        switched_baud: None,
    }
}
