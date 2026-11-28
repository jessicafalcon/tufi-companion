// What the rest of the app takes from the scorer. The session screen needs only this.
export { createCameraScorerModule, type CameraScorerModule, type PanelView } from './sessionModule';
// For the reviewer page's replay of a flagged rep (task 3.8): the order of a trace frame's points and the lines between them.
export { TRACE_BONES, TRACE_POINTS, traceLines, tracePointSeen, type TracePoint, type TracePointName } from './trace';
// For the session screen's looping reference of each exercise (D-071): one clean rep, in the trace's format.
export { referenceMotion, type ReferenceMotion } from './reference';
