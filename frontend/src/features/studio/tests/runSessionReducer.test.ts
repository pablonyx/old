import assert from 'assert';
import { runSessionReducer, initialState } from '../context/RunSession';

describe('runSessionReducer SET_STEP_STATUS', () => {
  it('updates status for a step', () => {
    let state = runSessionReducer(initialState, { t: 'SET_STEP_STATUS', payload: { stepId: '1', status: 'pending' } });
    assert.strictEqual(state.stepStatuses['1'], 'pending');
    state = runSessionReducer(state, { t: 'SET_STEP_STATUS', payload: { stepId: '1', status: 'running' } });
    assert.strictEqual(state.stepStatuses['1'], 'running');
  });
});
