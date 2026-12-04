use crate::error::Fault;
use crate::model::{ExtensionInfo, MoveField, ProtocolSpec, RegisterDef};

#[path = "crc_table.rs"]
mod crc_table;

#[derive(Debug)]
pub struct FrameError(pub Fault);

impl std::fmt::Display for FrameError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

pub fn encode_number(
    value: f64,
    size: u8,
    signed: bool,
    endian: &str,
    scale: f64,
) -> Result<Vec<u8>, FrameError> {
    if size == 0 || size > 8 {
        return Err(FrameError(Fault::diagnostic(
            "errors.invalidFrame",
            format!("不支持的字节长度 {size}"),
        )));
    }
    let scale = if scale == 0.0 { 1.0 } else { scale };
    let raw = (value / scale).round() as i64;
    let mut buf = if signed {
        raw.to_le_bytes()[..size as usize].to_vec()
    } else {
        (raw as u64).to_le_bytes()[..size as usize].to_vec()
    };
    if endian == "big" {
        buf.reverse();
    }
    Ok(buf)
}

pub fn decode_number(
    bytes: &[u8],
    signed: bool,
    sign_bit: Option<u8>,
    endian: &str,
    scale: f64,
) -> Result<f64, FrameError> {
    if bytes.is_empty() || bytes.len() > 8 {
        return Err(FrameError("errors.invalidFrame".into()));
    }
    let mut raw = bytes.to_vec();
    if endian == "big" {
        raw.reverse();
    }
    let mut wide = [0u8; 8];
    wide[..raw.len()].copy_from_slice(&raw);
    let mut number = if signed {
        let mut signed_wide = [0u8; 8];
        signed_wide[..raw.len()].copy_from_slice(&raw);
        if raw.last().is_some_and(|b| b & 0x80 != 0) {
            for slot in signed_wide.iter_mut().skip(raw.len()) {
                *slot = 0xFF;
            }
        }
        i64::from_le_bytes(signed_wide)
    } else {
        u64::from_le_bytes(wide) as i64
    };
    if let Some(bit) = sign_bit {
        let sign = 1i64 << bit;
        if number & sign != 0 {
            number = -(number & !sign);
        }
    }
    let scale = if scale == 0.0 { 1.0 } else { scale };
    Ok(number as f64 * scale)
}

pub fn build_instruction(
    protocol: &ProtocolSpec,
    id: u8,
    instruction: u8,
    params: &[u8],
) -> Result<Vec<u8>, FrameError> {
    match protocol.family.as_str() {
        "v1" => Ok(build_v1(protocol, id, instruction, params)),
        "v2" => Ok(build_v2(id, instruction, params)),
        other => Err(FrameError(Fault::diagnostic(
            "errors.unsupportedOperation",
            format!("协议族 {other} 由扩展函数处理"),
        ))),
    }
}

fn build_v1(protocol: &ProtocolSpec, id: u8, instruction: u8, params: &[u8]) -> Vec<u8> {
    let header = if protocol.tx_header.len() >= 2 {
        [protocol.tx_header[0], protocol.tx_header[1]]
    } else {
        [0xFF, 0xFF]
    };
    let len = (params.len() + 2) as u8;
    let mut packet = vec![header[0], header[1], id, len, instruction];
    packet.extend_from_slice(params);
    let sum: u32 = packet[2..].iter().map(|b| *b as u32).sum();
    packet.push((!sum) as u8);
    packet
}

fn crc16(data: &[u8]) -> u16 {
    let mut crc = 0u16;
    for byte in data {
        let index = (((crc >> 8) ^ (*byte as u16)) & 0xFF) as usize;
        crc = ((crc << 8) ^ crc_table::DXL_CRC[index]) & 0xFFFF;
    }
    crc
}

fn stuff(packet: &[u8]) -> Vec<u8> {
    if packet.len() < 8 {
        return packet.to_vec();
    }
    let mut out = packet[..7].to_vec();
    let body_end = packet.len().saturating_sub(2);
    let mut i = 7;
    while i < body_end {
        out.push(packet[i]);
        if i >= 2 && packet[i] == 0xFD && packet[i - 1] == 0xFF && packet[i - 2] == 0xFF {
            out.push(0xFD);
        }
        i += 1;
    }
    if out.len() != packet.len() - 2 {
        let len = (out.len() - 7 + 2) as u16;
        out[5] = (len & 0xFF) as u8;
        out[6] = (len >> 8) as u8;
    }
    let crc = crc16(&out);
    out.push((crc & 0xFF) as u8);
    out.push((crc >> 8) as u8);
    out
}

fn build_v2(id: u8, instruction: u8, params: &[u8]) -> Vec<u8> {
    let length = (params.len() + 3) as u16;
    let mut packet = vec![
        0xFF,
        0xFF,
        0xFD,
        0x00,
        id,
        (length & 0xFF) as u8,
        (length >> 8) as u8,
        instruction,
    ];
    packet.extend_from_slice(params);
    packet.push(0);
    packet.push(0);
    stuff(&packet)
}

pub fn read_params(protocol: &ProtocolSpec, address: u16, size: u8) -> Vec<u8> {
    if protocol.family == "v2" {
        vec![(address & 0xFF) as u8, (address >> 8) as u8, size, 0]
    } else {
        vec![address as u8, size]
    }
}

pub fn write_params(protocol: &ProtocolSpec, address: u16, data: &[u8]) -> Vec<u8> {
    let mut params = Vec::new();
    if protocol.family == "v2" {
        params.push((address & 0xFF) as u8);
        params.push((address >> 8) as u8);
    } else {
        params.push(address as u8);
    }
    params.extend_from_slice(data);
    params
}

pub struct Reply {
    #[allow(dead_code)]
    pub id: u8,
    pub error: u8,
    pub params: Vec<u8>,
}

pub fn build_ruicheng(id: u8, command: u8, data: &[u8]) -> Vec<u8> {
    let mut packet = vec![0xAB, id, (5 + data.len()) as u8, command];
    packet.extend_from_slice(data);
    packet.push(ruicheng_checksum(&packet));
    packet
}

fn ruicheng_checksum(data: &[u8]) -> u8 {
    let mut sum1 = 0xABu16;
    let mut sum2 = 0xACu16;
    for byte in data {
        sum1 = (sum1 + *byte as u16) & 0xFF;
        sum2 = (sum2 + sum1) & 0xFF;
    }
    ((sum1 + sum2) & 0xFF) as u8
}

pub fn parse_reply(protocol: &ProtocolSpec, buffer: &[u8]) -> Option<(Reply, usize)> {
    match protocol.family.as_str() {
        "v2" => parse_v2(buffer),
        "rc" => parse_ruicheng(buffer),
        _ => parse_v1(protocol, buffer),
    }
}

fn parse_ruicheng(buffer: &[u8]) -> Option<(Reply, usize)> {
    let start = buffer.iter().position(|byte| *byte == 0xAC)?;
    if buffer.len() < start + 5 {
        return None;
    }
    let len = buffer[start + 2] as usize;
    if len < 5 || buffer.len() < start + len {
        return None;
    }
    let frame = &buffer[start..start + len];
    if ruicheng_checksum(&frame[..len - 1]) != frame[len - 1] {
        return None;
    }
    let command = frame[3];
    let params = frame[4..len - 1].to_vec();
    let error = if command == 0x80 {
        params.first().copied().unwrap_or(1)
    } else {
        0
    };
    Some((
        Reply {
            id: frame[1],
            error,
            params,
        },
        start + len,
    ))
}

fn parse_v1(protocol: &ProtocolSpec, buffer: &[u8]) -> Option<(Reply, usize)> {
    let h0 = *protocol.rx_header.first().unwrap_or(&0xFF);
    let h1 = *protocol.rx_header.get(1).unwrap_or(&0xFF);
    let start = buffer.windows(2).position(|w| w[0] == h0 && w[1] == h1)?;
    if buffer.len() < start + 6 {
        return None;
    }
    let len = buffer[start + 3] as usize;
    let total = len + 4;
    if buffer.len() < start + total || len < 2 {
        return None;
    }
    let frame = &buffer[start..start + total];
    let sum: u32 = frame[2..frame.len() - 1].iter().map(|b| *b as u32).sum();
    if frame[frame.len() - 1] != (!sum) as u8 {
        return None;
    }
    let param_len = len - 2;
    let params = frame[6..6 + param_len].to_vec();
    Some((
        Reply {
            id: frame[2],
            error: frame[4],
            params,
        },
        start + total,
    ))
}

fn parse_v2(buffer: &[u8]) -> Option<(Reply, usize)> {
    let start = buffer
        .windows(4)
        .position(|w| w[0] == 0xFF && w[1] == 0xFF && w[2] == 0xFD && w[3] != 0xFD)?;
    if buffer.len() < start + 11 {
        return None;
    }
    let len = u16::from_le_bytes([buffer[start + 5], buffer[start + 6]]) as usize;
    let total = len + 7;
    if buffer.len() < start + total || len < 3 {
        return None;
    }
    let frame = &buffer[start..start + total];
    let crc = u16::from_le_bytes([frame[frame.len() - 2], frame[frame.len() - 1]]);
    if crc16(&frame[..frame.len() - 2]) != crc {
        return None;
    }
    let mut unstuffed = frame.to_vec();
    remove_stuffing(&mut unstuffed);
    let len = u16::from_le_bytes([unstuffed[5], unstuffed[6]]) as usize;
    if unstuffed.len() < len + 7 {
        return None;
    }
    let params = if len > 4 {
        unstuffed[9..7 + len - 2].to_vec()
    } else {
        Vec::new()
    };
    Some((
        Reply {
            id: unstuffed[4],
            error: unstuffed[8],
            params,
        },
        start + total,
    ))
}

fn remove_stuffing(packet: &mut Vec<u8>) {
    if packet.len() < 10 {
        return;
    }
    let len = u16::from_le_bytes([packet[5], packet[6]]) as usize;
    let mut body = Vec::new();
    let mut i = 7;
    let end = 7 + len.saturating_sub(2);
    while i < end && i < packet.len() {
        body.push(packet[i]);
        if i + 1 < packet.len()
            && packet[i] == 0xFD
            && packet.get(i + 1) == Some(&0xFD)
            && packet.get(i - 1) == Some(&0xFF)
            && packet.get(i - 2) == Some(&0xFF)
        {
            i += 1;
        }
        i += 1;
    }
    let crc = if packet.len() >= 2 {
        packet[packet.len() - 2..].to_vec()
    } else {
        vec![]
    };
    let new_len = (body.len() + 2) as u16;
    let mut rebuilt = packet[..5].to_vec();
    rebuilt.push((new_len & 0xFF) as u8);
    rebuilt.push((new_len >> 8) as u8);
    rebuilt.extend(body);
    rebuilt.extend(crc);
    *packet = rebuilt;
}

pub fn encode_move(
    info: &ExtensionInfo,
    position: f64,
    speed: f64,
    accel: f64,
) -> Result<(u32, Vec<u8>), FrameError> {
    let op = info
        .operations
        .move_to
        .as_ref()
        .ok_or_else(|| FrameError("errors.unsupportedOperation".into()))?;
    let mut data = Vec::new();
    for field in &op.fields {
        data.extend(encode_field(info, field, position, speed, accel)?);
    }
    Ok((op.address, data))
}

fn encode_field(
    info: &ExtensionInfo,
    field: &MoveField,
    position: f64,
    speed: f64,
    accel: f64,
) -> Result<Vec<u8>, FrameError> {
    if !field.constant.is_empty() {
        return Ok(field.constant.clone());
    }
    let value = match field.field.as_str() {
        "position" => position,
        "speed" => speed,
        "accel" | "time" => accel,
        other => {
            return Err(FrameError(Fault::diagnostic(
                "errors.invalidFrame",
                format!("未知运动字段 {other}"),
            )))
        }
    };
    encode_number(value, field.size, field.signed, &info.protocol.endian, 1.0)
}

pub fn register_by_address(info: &ExtensionInfo, address: u16) -> Result<&RegisterDef, FrameError> {
    info.registers
        .iter()
        .find(|r| r.address == u32::from(address))
        .ok_or_else(|| {
            FrameError(Fault::diagnostic(
                "errors.unsupportedOperation",
                format!("扩展里没有地址 {address}"),
            ))
        })
}

pub fn telemetry_registers(info: &ExtensionInfo) -> Vec<&RegisterDef> {
    info.registers
        .iter()
        .filter(|r| {
            r.chart
                || r.gauge.is_some()
                || matches!(
                    r.role.as_str(),
                    "position" | "speed" | "torque" | "voltage" | "temperature" | "current"
                )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ProtocolSpec;

    fn v1() -> ProtocolSpec {
        ProtocolSpec {
            family: "v1".into(),
            tx_header: vec![0xFF, 0xFF],
            rx_header: vec![0xFF, 0xFF],
            endian: "little".into(),
        }
    }

    #[test]
    fn ruicheng_ping_uses_ab_checksum() {
        assert_eq!(
            build_ruicheng(1, 0x02, &[]),
            vec![0xAB, 0x01, 0x05, 0x02, 0x71]
        );
    }

    #[test]
    fn ping_checksum_matches_bus_layout() {
        let packet = build_v1(&v1(), 1, 1, &[]);
        assert_eq!(packet, vec![0xFF, 0xFF, 0x01, 0x02, 0x01, 0xFB]);
    }

    #[test]
    fn protocol2_ping_matches_dynamixel_crc() {
        let protocol = ProtocolSpec {
            family: "v2".into(),
            tx_header: vec![],
            rx_header: vec![],
            endian: "little".into(),
        };
        let packet = build_instruction(&protocol, 1, 1, &[]).unwrap();
        assert_eq!(
            packet,
            vec![0xFF, 0xFF, 0xFD, 0x00, 0x01, 0x03, 0x00, 0x01, 0x19, 0x4E]
        );
    }

    #[test]
    fn scales_voltage_and_signed_position() {
        let shown = decode_number(&[120], false, None, "little", 0.1).unwrap();
        assert!((shown - 12.0).abs() < 1e-6);
        let bytes = encode_number(-1350.0, 4, true, "little", 1.0).unwrap();
        let back = decode_number(&bytes, true, None, "little", 1.0).unwrap();
        assert!((back + 1350.0).abs() < 1e-6);
    }
}
