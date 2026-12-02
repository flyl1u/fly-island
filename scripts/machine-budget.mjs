// How much of this machine local verification may take, so a run leaves the PC usable.
// Parallelism used to follow the core count alone; on a many-core PC with 16 GB that meant three
// Cargo builds and six browsers at once, and the desktop swapped until the run ended.
import { availableParallelism, constants, setPriority, totalmem } from "node:os";

const GB = 1024 ** 3;

export function machine() {
  return { cores: availableParallelism(), memoryGb: totalmem() / GB };
}

/** Runs this process, and the compilers and browsers it starts, below the apps in use. */
export function yieldToDesktop() {
  try {
    setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Best effort: the run still works at normal priority.
  }
}

/** Compiler processes per Cargo build; one rustc of this crate can take 1–2 GB. */
export function cargoJobs({ cores, memoryGb }) {
  return Math.max(1, Math.min(Math.floor(cores / 4), Math.floor(memoryGb / 5)));
}

/** Whether the Cargo builds may run side by side; below 32 GB they run one after another. */
export function parallelCargo({ memoryGb }) {
  return memoryGb >= 32;
}

/** Headless browsers for regression pages, each with its renderer and GPU process. */
export function browserWorkers({ cores, memoryGb = Infinity }) {
  return Math.max(1, Math.min(6, Math.floor(cores / 4), Math.floor(memoryGb / 6)));
}
