import { Component, type ErrorInfo, type ReactNode } from "react";
import { t, useI18n } from "./i18n";

// 界面出错时兜底。没有这层，任意一处渲染抛异常都会让 React 卸载整棵树，
// 用户只看到一片底色，既不知道出了什么事，也没法自己恢复。
// 这里把错误原文和堆栈摆出来，用户能截图反馈，也留一个重载按钮。
interface State {
  error: Error | null;
  stack: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, stack: "" };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ stack: info.componentStack || "" });
    // 保留到控制台，打包后的版本用开发者工具也能看到。
    console.error("[界面错误]", error, info.componentStack);
  }

  render() {
    const { error, stack } = this.state;
    if (!error) return this.props.children;
    return <CrashScreen error={error} stack={stack} onBack={() => this.setState({ error: null, stack: "" })} />;
  }
}

function CrashScreen({ error, stack, onBack }: { error: Error; stack: string; onBack: () => void }) {
  useI18n();
  return (
    <div className="crash">
      <div className="crash-box">
        <h1>{t("app.somethingWentWrong")}</h1>
        <p>{t("app.appIsStillRunningOnlyThis")}</p>
        <pre>{String(error.stack || error.message || error)}</pre>
        {stack && <details><summary>{t("app.componentStack")}</summary><pre>{stack}</pre></details>}
        <div className="crash-actions">
          <button type="button" onClick={() => window.location.reload()}>{t("app.reload")}</button>
          <button type="button" className="secondary" onClick={onBack}>{t("common.back")}</button>
        </div>
      </div>
    </div>
  );
}
