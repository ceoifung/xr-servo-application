use crate::error::Fault;
use boa_engine::{Context, Source};

use crate::model::{ExtensionInfo, JsRecipe};

pub fn load_info(source: &str) -> Result<ExtensionInfo, Fault> {
    let json = eval_string(
        source,
        r#"
        const Ext = globalThis.Extension;
        if (!Ext) throw new Error("errors.extensionInvalid");
        const ext = typeof Ext === "function" ? new Ext() : Ext;
        if (!ext.getInfo) throw new Error("errors.extensionInvalid");
        JSON.stringify(ext.getInfo());
        "#,
    )?;
    let info: ExtensionInfo = serde_json::from_str(&json).map_err(|err| {
        Fault::diagnostic(
            "errors.extensionInvalid",
            format!("扩展 getInfo() 无法解析：{err}"),
        )
    })?;
    validate_info(&info)?;
    Ok(info)
}

pub fn call_recipe(source: &str, method: &str, args_json: &str) -> Result<Option<JsRecipe>, Fault> {
    if !method
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
    {
        return Err("errors.extensionInvalid".into());
    }
    let code = format!(
        r#"
        const Ext = globalThis.Extension;
        const ext = typeof Ext === "function" ? new Ext() : Ext;
        if (typeof ext.{method} !== "function") "null";
        else {{
          const value = ext.{method}({args_json});
          value === undefined ? "null" : JSON.stringify(value);
        }}
        "#
    );
    let json = eval_string(source, &code)?;
    if json == "null" {
        return Ok(None);
    }
    serde_json::from_str(&json).map(Some).map_err(|err| {
        Fault::diagnostic(
            "errors.extensionInvalid",
            format!("扩展 {method} 返回值无法解析：{err}"),
        )
    })
}

fn eval_string(source: &str, code: &str) -> Result<String, Fault> {
    let mut context = limited_context();
    if source.len() > 2_000_000 {
        return Err("package.extensionScriptExceeds2Mb".into());
    }
    context.eval(Source::from_bytes(source)).map_err(|err| {
        Fault::diagnostic(
            "errors.extensionRuntime",
            format!("扩展脚本执行失败：{err}"),
        )
    })?;
    let value = context.eval(Source::from_bytes(code)).map_err(|err| {
        Fault::diagnostic("errors.extensionRuntime", format!("扩展调用失败：{err}"))
    })?;
    value
        .to_string(&mut context)
        .map_err(|err| {
            Fault::diagnostic(
                "errors.extensionInvalid",
                format!("扩展结果无法读取：{err}"),
            )
        })
        .map(|text| text.to_std_string_escaped())
}

pub fn limited_context() -> Context {
    let mut context = Context::default();
    context
        .runtime_limits_mut()
        .set_loop_iteration_limit(200_000);
    context.runtime_limits_mut().set_recursion_limit(64);
    context.runtime_limits_mut().set_stack_size_limit(16_384);
    context
}

pub fn validate_info(info: &ExtensionInfo) -> Result<(), Fault> {
    if !matches!(info.api_version, 1 | 2) {
        return Err(Fault::diagnostic(
            "errors.extensionInvalid",
            format!("不支持扩展 API {}，请升级软件", info.api_version),
        ));
    }
    if info.id.is_empty() || info.name.is_empty() {
        return Err("errors.extensionInvalid".into());
    }
    if info.scan.from > info.scan.to || info.scan.to - info.scan.from > 65535 {
        return Err("errors.extensionInvalid".into());
    }
    if info.api_version == 1
        && (info.broadcast_id > 255
            || info.scan.to > 255
            || info.registers.iter().any(|r| r.address > 65535))
    {
        return Err("errors.legacyRange".into());
    }
    if !(5..=8).contains(&info.serial.data_bits)
        || !matches!(info.serial.stop_bits, 1 | 2)
        || !matches!(info.serial.parity.as_str(), "none" | "odd" | "even")
    {
        return Err("project.serialFormatIsInvalid".into());
    }
    let mut addresses = std::collections::HashSet::new();
    for r in &info.registers {
        if !addresses.insert(r.address)
            || r.size == 0
            || r.size > 8
            || !r.scale.is_finite()
            || r.scale == 0.0
        {
            return Err(Fault::diagnostic(
                "errors.extensionInvalid",
                format!("寄存器 {} 的地址、宽度或比例无效", r.name),
            ));
        }
    }
    Ok(())
}

/// Boa contexts stay on their worker thread. A loaded extension keeps its instance
/// between calls; no serial operation reconstructs the JS runtime.
pub struct Runtime {
    sender: std::sync::mpsc::Sender<(
        String,
        serde_json::Value,
        std::sync::mpsc::Sender<Result<serde_json::Value, Fault>>,
    )>,
}
impl Runtime {
    pub fn new(source: &str) -> Result<Self, Fault> {
        if source.len() > 2_000_000 {
            return Err("package.extensionScriptExceeds2Mb".into());
        }
        let source = source.to_owned();
        let (sender, receiver) = std::sync::mpsc::channel::<(
            String,
            serde_json::Value,
            std::sync::mpsc::Sender<Result<serde_json::Value, Fault>>,
        )>();
        let (ready_tx, ready_rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut ctx = limited_context();
            let init = ctx.eval(Source::from_bytes(&source)).and_then(|_| ctx.eval(Source::from_bytes(
                "globalThis.__xrExt = typeof globalThis.Extension === 'function' ? new globalThis.Extension() : globalThis.Extension; if (!__xrExt || typeof __xrExt.encode !== 'function' || typeof __xrExt.decode !== 'function') throw Error('API 2 requires encode and decode');"
            ))).map(|_| ()).map_err(|e| Fault::diagnostic("errors.extensionRuntime", format!("扩展初始化失败：{e}")));
            let ok = init.is_ok();
            let _ = ready_tx.send(init);
            if !ok {
                return;
            }
            for (method, args, reply) in receiver {
                let code = format!("JSON.stringify((()=>{{try{{return typeof __xrExt[{method:?}] === 'function' ? __xrExt[{method:?}]({args}) : null;}}catch(e){{return {{__xrError: e && typeof e.code === 'string' ? {{code:e.code,params:e.params||{{}}}} : String(e)}};}}}})())");
                let result = ctx
                    .eval(Source::from_bytes(&code))
                    .map_err(|e| {
                        Fault::diagnostic(
                            "errors.extensionRuntime",
                            format!("扩展 {method} 失败：{e}"),
                        )
                    })
                    .and_then(|v| {
                        v.to_string(&mut ctx)
                            .map_err(|e| Fault::diagnostic("errors.extensionRuntime", e))
                    })
                    .and_then(|s| {
                        let s = s.to_std_string_escaped();
                        if s.len() > 2_000_000 {
                            Err("errors.extensionInvalid".into())
                        } else {
                            let value: serde_json::Value = serde_json::from_str(&s)
                                .map_err(|e| Fault::diagnostic("errors.extensionInvalid", e))?;
                            if let Some(error) = value.get("__xrError") {
                                Err(Fault::extension(error.clone()))
                            } else {
                                Ok(value)
                            }
                        }
                    });
                let _ = reply.send(result);
            }
        });
        ready_rx.recv().map_err(|_| "errors.extensionRuntime")??;
        Ok(Self { sender })
    }
    pub fn call(&self, method: &str, args: serde_json::Value) -> Result<serde_json::Value, Fault> {
        if !matches!(method, "encode" | "decode" | "plan" | "calculateCheck") {
            return Err("errors.unsupportedOperation".into());
        }
        let (tx, rx) = std::sync::mpsc::channel();
        self.sender
            .send((method.into(), args, tx))
            .map_err(|_| "errors.extensionRuntime")?;
        rx.recv()
            .map_err(|_| Fault::from("errors.extensionRuntime"))?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sample_extension_declares_current() {
        let source = include_str!("../../servo_sdk/extensions/xr-3230/extension.js");
        let info = load_info(source).unwrap();
        assert_eq!(info.id, "xr-3230");
        assert_eq!(info.api_version, 2);
        assert!(info.registers.is_empty());
        assert!(info
            .rows
            .iter()
            .any(|item| item.role == "current" && item.chart));
        assert_eq!(
            info.rows.iter().find(|item| item.id == "id").unwrap().address,
            Some(5)
        );
        assert!(info.operations.move_to.is_some());
        assert!(info.operations.unlock_eprom.is_some());
    }

    #[test]
    fn every_shipped_extension_loads() {
        for source in [
            include_str!("../../servo_sdk/extensions/xr-3230/extension.js"),
            include_str!("../../servo_sdk/extensions/xr-d029/extension.js"),
            include_str!("../../servo_sdk/extensions/xr-s270/extension.js"),
            include_str!("../../servo_sdk/extensions/xr-sy15a/extension.js"),
            include_str!("../../servo_sdk/extensions/xr-gdc/extension.js"),
            include_str!("../../servo_sdk/extensions/xr-s270e/extension.js"),
            include_str!("../../servo_sdk/extensions/xr-s270gab/extension.js"),
            include_str!("../../servo_sdk/extensions/xr-gdcm/extension.js"),
        ] {
            let info = load_info(source).unwrap();
            assert_eq!(info.api_version, 2, "{}", info.id);
            assert!(info.registers.is_empty(), "{}", info.id);
            assert!(!info.rows.is_empty(), "{}", info.id);
            assert!(
                info.rows.iter().any(|row| row.chart || row.gauge.is_some()),
                "{}",
                info.id
            );
            assert!(info.operations.move_to.is_some(), "{}", info.id);
        }
    }
}
