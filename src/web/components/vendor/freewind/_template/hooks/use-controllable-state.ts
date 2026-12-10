import { useCallback, useLayoutEffect, useRef, useState } from "react";

interface ControllableStateOptions<T> {
	/** 传了值就由调用方控制，组件不再自己改它。 */
	prop: T | undefined;
	/** 非受控时的初始值。 */
	defaultProp: T;
	/** 受控与非受控都会触发，调用方不必区分两种用法。 */
	onChange?: (value: T) => void;
}

/**
 * 一个值既能被调用方控制，也能由组件自己维护，外面只看到一个 setter。
 * 受控时不写内部状态，改动一律通过 `onChange` 交回调用方。
 */
export function useControllableState<T>({
	prop,
	defaultProp,
	onChange,
}: ControllableStateOptions<T>) {
	const [internal, setInternal] = useState(defaultProp);
	const isControlled = prop !== undefined;
	const value = isControlled ? prop : internal;

	// 回调存 ref 而不是进 setter 的依赖，setter 身份才稳定，下游的 memo 不会每次渲染都失效。
	const onChangeRef = useRef(onChange);

	useLayoutEffect(() => {
		onChangeRef.current = onChange;
	});

	const setValue = useCallback(
		(next: T) => {
			if (!isControlled) setInternal(next);
			onChangeRef.current?.(next);
		},
		[isControlled],
	);

	return [value, setValue] as const;
}
