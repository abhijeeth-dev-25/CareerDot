import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingState,
  SegmentedControl,
  Select,
  StatusIndicator,
  Switch,
  Tooltip,
} from '@/src/shared/ui';

describe('shared UI primitives', () => {
  it('handles Button loading and disabled states', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    );

    const btn = screen.getByRole('button', { name: 'Save' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    await user.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders IconButton with required accessible name and Tooltip on focus', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Refresh list">
        <IconButton aria-label="Refresh">R</IconButton>
      </Tooltip>,
    );

    const btn = screen.getByRole('button', { name: 'Refresh' });
    await user.tab();
    expect(btn).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Refresh list');
  });

  it('associates Input and Select labels and error alerts', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <div>
        <Input label="Search Query" error="Required field" />
        <Select
          label="Work Mode"
          value="remote"
          onChange={onChange}
          options={[
            { value: 'remote', label: 'Remote' },
            { value: 'hybrid', label: 'Hybrid' },
          ]}
        />
      </div>,
    );

    const input = screen.getByLabelText('Search Query');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Required field');

    const select = screen.getByLabelText('Work Mode');
    await user.selectOptions(select, 'hybrid');
    expect(onChange).toHaveBeenCalled();
  });

  it('toggles Checkbox and Switch via keyboard and click', async () => {
    function Demo() {
      const [checked, setChecked] = useState(false);
      return (
        <div>
          <Checkbox label="Include archived" />
          <Switch label="Auto-refresh" checked={checked} onCheckedChange={setChecked} />
        </div>
      );
    }

    const user = userEvent.setup();
    render(<Demo />);

    const checkbox = screen.getByLabelText('Include archived');
    await user.click(checkbox);
    expect(checkbox).toBeChecked();

    const toggle = screen.getByRole('switch', { name: 'Auto-refresh' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  it('opens Dialog, closes on Escape, and restores focus to trigger', async () => {
    function DialogDemo() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <Button
            onClick={() => {
              setOpen(true);
            }}
          >
            Open Modal
          </Button>
          <Dialog
            open={open}
            onClose={() => {
              setOpen(false);
            }}
            title="Confirm Action"
          >
            <p>Dialog body content</p>
          </Dialog>
        </div>
      );
    }

    const user = userEvent.setup();
    render(<DialogDemo />);

    const trigger = screen.getByRole('button', { name: 'Open Modal' });
    await user.click(trigger);
    expect(screen.getByRole('heading', { name: 'Confirm Action' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('heading', { name: 'Confirm Action' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('renders StatusIndicator, EmptyState, LoadingState, and ErrorState', () => {
    render(
      <div>
        <StatusIndicator tone="success" label="Ready" />
        <EmptyState icon={<span>*</span>} title="Nothing here" description="Add an item." />
        <LoadingState label="Syncing…" />
        <ErrorState message="Connection lost" />
      </div>,
    );

    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Syncing…');
    expect(screen.getByRole('alert')).toHaveTextContent('Connection lost');
  });

  it('supports SegmentedControl selection and arrow-key navigation', async () => {
    function SegmentedDemo() {
      const [val, setVal] = useState<'a' | 'b' | 'c'>('a');
      return (
        <SegmentedControl
          label="View"
          value={val}
          onChange={setVal}
          options={[
            { value: 'a', label: 'First' },
            { value: 'b', label: 'Second' },
            { value: 'c', label: 'Third' },
          ]}
        />
      );
    }

    const user = userEvent.setup();
    render(<SegmentedDemo />);

    const first = screen.getByRole('radio', { name: 'First' });
    const second = screen.getByRole('radio', { name: 'Second' });
    expect(first).toHaveAttribute('aria-checked', 'true');

    first.focus();
    await user.keyboard('{ArrowRight}');
    expect(second).toHaveAttribute('aria-checked', 'true');
  });
});
