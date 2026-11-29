import { fieldScore } from '../../field-observation/score'
export const score = (input: Parameters<typeof fieldScore>[1]) => fieldScore('nineholepeg', input)
