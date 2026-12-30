import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DateInput } from './DateInput';

function TestDateInput({ clearOnInvalid = false }: { clearOnInvalid?: boolean }) {
  const [date, setDate] = useState('2026-12-29');
  return (
    <form aria-label="Date filter">
      <label htmlFor="test-date">Appointment date</label>
      <DateInput
        id="test-date"
        value={date}
        onValueChange={setDate}
        clearOnInvalid={clearOnInvalid}
        min="2026-01-01"
        max="2028-12-31"
      />
      <output aria-label="Selected ISO date">{date}</output>
    </form>
  );
}

afterEach(cleanup);

describe('DateInput', () => {
  it('uses day/month/year for display and commits valid dates in ISO format', () => {
    render(<TestDateInput />);
    const field = screen.getByRole('textbox', { name: 'Appointment date' });
    const selected = screen.getByLabelText('Selected ISO date');
    expect(field).toHaveValue('29/12/2026');

    fireEvent.change(field, { target: { value: '31/02/2027' } });
    expect(field).toBeInvalid();
    expect(selected).toHaveTextContent('2026-12-29');

    fireEvent.change(field, { target: { value: '29022028' } });
    expect(field).toBeValid();
    expect(field).toHaveValue('29/02/2028');
    expect(selected).toHaveTextContent('2028-02-29');

    fireEvent.change(field, { target: { value: '2026-01-08' } });
    expect(field).toHaveValue('08/01/2026');
    expect(selected).toHaveTextContent('2026-01-08');
  });

  it('keeps the calendar picker and its bounds while displaying the picked date consistently', () => {
    const { container } = render(<TestDateInput />);
    const picker = container.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(picker).toHaveAttribute('min', '2026-01-01');
    expect(picker).toHaveAttribute('max', '2028-12-31');
    expect(picker.form).toBeNull();

    const showPicker = vi.fn();
    Object.defineProperty(picker, 'showPicker', { value: showPicker });
    fireEvent.click(screen.getByRole('button', { name: 'Open calendar' }));
    expect(showPicker).toHaveBeenCalledOnce();

    fireEvent.change(picker, { target: { value: '2027-01-02' } });
    expect(screen.getByRole('textbox', { name: 'Appointment date' })).toHaveValue('02/01/2027');
    expect(screen.getByLabelText('Selected ISO date')).toHaveTextContent('2027-01-02');
  });

  it('lets an editor invalidate the previous date while keeping an unfinished entry visible', () => {
    render(<TestDateInput clearOnInvalid />);
    const field = screen.getByRole('textbox', { name: 'Appointment date' });
    const selected = screen.getByLabelText('Selected ISO date');

    fireEvent.change(field, { target: { value: '30/12/' } });
    expect(field).toHaveValue('30/12/');
    expect(field).toBeInvalid();
    expect(selected).toBeEmptyDOMElement();

    fireEvent.change(field, { target: { value: '30/12/2026' } });
    expect(field).toBeValid();
    expect(selected).toHaveTextContent('2026-12-30');
  });
});
