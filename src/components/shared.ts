import type { ActionResult, GameState } from '../game/types';

export type ToastTone = 'ok' | 'error' | 'info';
export type ToastFn = (text: string, tone?: ToastTone) => void;
export type SetGame = (next: GameState) => void;
export type OpenPurchase = (storeId: string, productId: string) => void;

/** Применяет результат действия движка: при успехе обновляет состояние и показывает тост, при ошибке – объясняет её. */
export function runResult(res: ActionResult, setGame: SetGame, toast: ToastFn, successMsg?: string): boolean {
  if (res.ok) {
    setGame(res.state);
    if (successMsg) toast(successMsg, 'ok');
    return true;
  }
  toast(res.error, 'error');
  return false;
}
