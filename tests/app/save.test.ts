import { describe, expect, it } from 'vitest';
import { pickType } from '../../src/app/save';

describe('save picker type', () => {
  it('follows the file extension (IFC, IFC ZIP, PNG picture, CSV schedule), IFC for anything else', () => {
    expect(pickType('house.ifc').accept).toEqual({ 'application/x-step': ['.ifc'] });
    expect(pickType('house.IFCZIP').accept).toEqual({ 'application/zip': ['.ifczip'] });
    expect(pickType('house.ifc', true).description).toBe('IFC ZIP');
    expect(pickType('house-20261209.png').accept).toEqual({ 'image/png': ['.png'] });
    expect(pickType('schedule.csv').accept).toEqual({ 'text/csv': ['.csv'] });
    expect(pickType('noext').description).toBe('IFC');
  });
});
