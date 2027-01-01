// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useClosing } from "./closing";

afterEach(() => {
   cleanup();
   vi.useRealTimers();
});

it("leaves the standard finale alone on denial or error", async () => {
   vi.useFakeTimers();
   const read = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error());
   const check = vi.fn();
   const { result, rerender } = renderHook(
      (visit) => useClosing(read, visit, check),
      { initialProps: 1 }
   );
   for (const visit of [1, 2]) {
      rerender(visit);
      await act(() => vi.advanceTimersByTimeAsync(9000));
      expect(result.current.message).toBeNull();
      expect(result.current.returned).toBe(false);
   }
   expect(check).not.toHaveBeenCalled();
});

it("discards a late result on navigation or a changed session", async () => {
   vi.useFakeTimers();
   const pending = Promise.withResolvers<string>();
   const read = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue("fixture");
   const check = vi.fn().mockResolvedValue(null);
   const { result, rerender } = renderHook(
      (visit) => useClosing(read, visit, check),
      { initialProps: 1 }
   );
   await act(() => vi.advanceTimersByTimeAsync(9000));
   rerender(2);
   await act(async () => pending.resolve("fixture"));
   expect(check).not.toHaveBeenCalled();
   await act(() => vi.advanceTimersByTimeAsync(9000));
   expect(check).toHaveBeenCalledOnce();
   expect(result.current.message).toBeNull();
});

it("counts only visible time and resets the wait on a new visit", async () => {
   vi.useFakeTimers();
   const read = vi.fn().mockResolvedValue("fixture");
   const check = vi.fn(async () => Date.now() + 60000);
   const { rerender } = renderHook(
      (visit) => useClosing(visit ? read : undefined, visit || 1, check),
      { initialProps: 1 }
   );
   await act(() => vi.advanceTimersByTimeAsync(6000));
   rerender(0);
   await act(() => vi.advanceTimersByTimeAsync(30000));
   rerender(1);
   await act(() => vi.advanceTimersByTimeAsync(2499));
   expect(read).not.toHaveBeenCalled();
   await act(() => vi.advanceTimersByTimeAsync(1));
   expect(read).toHaveBeenCalledOnce();
   rerender(2);
   await act(() => vi.advanceTimersByTimeAsync(8499));
   expect(read).toHaveBeenCalledOnce();
});

it("clears on shield and expires if revalidation stalls", async () => {
   vi.useFakeTimers();
   const read = vi.fn().mockResolvedValue("fixture");
   const check = vi.fn().mockImplementation(async () => Date.now() + 60000);
   const { result, rerender } = renderHook(
      (shield) => useClosing(shield ? undefined : read, 1, check),
      { initialProps: false }
   );
   await act(() => vi.advanceTimersByTimeAsync(9000));
   expect(result.current.message).toBe("fixture");
   rerender(true);
   expect(result.current.message).toBeNull();
   rerender(false);
   await act(() => vi.advanceTimersByTimeAsync(1));
   expect(read).toHaveBeenCalledTimes(2);
   expect(result.current.message).toBe("fixture");
   check.mockReturnValue(new Promise(() => {}));
   await act(() => vi.advanceTimersByTimeAsync(20000));
   expect(result.current.message).toBeNull();
});
