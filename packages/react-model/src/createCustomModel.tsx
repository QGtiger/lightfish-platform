import { createContext, useContext, type ReactNode } from "react";

/**
 * Provider 组件除了 children 外需要接收的 props。
 * 如果用户 hook 不需要参数，则只传 children；否则需额外传 value prop。
 */
type ProviderPropsBase = { children: ReactNode };

/**
 * 将一个自定义 React Hook 桥接到 Context 模式，返回 { Provider, useModel }。
 *
 * 典型用途：将业务逻辑封装在 hook 中，通过 Context 下发到子组件树，
 * 避免逐层 prop drilling，同时保持 hook 的可测试性和可组合性。
 *
 * @param useHook - 任意自定义 hook。其第一个参数类型 P 会映射为 Provider 的 value prop 类型。
 * @returns { Provider, useModel }
 *   - Provider: 运行 useHook 并将返回值注入 Context
 *   - useModel: 在子组件中读取 Context 中的 hook 返回值
 *
 * @example
 * ```tsx
 * // 定义 model
 * function useCounter(initial: { count: number }) {
 *   const [count, setCount] = useState(initial.count);
 *   return { count, increment: () => setCount(c => c + 1) };
 * }
 * const { Provider, useModel } = createCustomModel(useCounter);
 *
 * // 在组件树顶层注入
 * function App() {
 *   return (
 *     <Provider value={{ count: 0 }}>
 *       <Child />
 *     </Provider>
 *   );
 * }
 *
 * // 在任意子组件消费
 * function Child() {
 *   const { count, increment } = useModel();
 *   return <button onClick={increment}>{count}</button>;
 * }
 * ```
 */
export function createCustomModel<
  F extends (props: any) => any,
  T = ReturnType<F>,
  P = Parameters<F>[0],
>(useHook: F) {
  const Context = createContext<T | undefined>(undefined);

  /**
   * Provider 的 props 类型取决于 hook 是否接收参数：
   * - 若 P 为 undefined（无参数），只需 children
   * - 否则需额外传 value: P
   */
  type ProviderProps = P extends undefined
    ? ProviderPropsBase
    : ProviderPropsBase & { value: P };

  /**
   * Provider 组件。
   * 运行 useHook 并将返回值写入 Context，注入到子组件树。
   */
  function Provider(props: ProviderProps) {
    const { children, ...rest } = props;
    const hookProps: P = ("value" in rest ? rest.value : {}) as P;
    const state = useHook(hookProps) as T;
    return <Context.Provider value={state}>{children}</Context.Provider>;
  }

  /**
   * 消费 hook 返回值的 hook。
   * 必须在 Provider 内部调用，否则抛出错误。
   */
  function useModel(): T {
    const context = useContext(Context);
    if (context === undefined) {
      throw new Error("useModel must be used within a Provider");
    }
    return context;
  }

  return { Provider, useModel };
}
