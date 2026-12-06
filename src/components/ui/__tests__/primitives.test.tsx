import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Coins, Settings } from 'lucide-react';
import {
  Badge,
  Button,
  Input,
  Modal,
  Panel,
  Slider,
  Tabs,
  ToggleSwitch,
} from '../index';

describe('UI Primitives (Cel-Shaded Paper Craft)', () => {
  describe('Button', () => {
    it('automatically sets data-keep-ink="true" on gold variant and invokes onClick', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();

      const { rerender } = render(
        <Button variant="gold" onClick={onClick} icon={<Coins size={16} strokeWidth={2.2} />}>
          Chạy & Quy Đổi
        </Button>
      );

      const goldBtn = screen.getByRole('button', { name: 'Chạy & Quy Đổi' });
      expect(goldBtn).toHaveAttribute('data-keep-ink', 'true');
      expect(goldBtn).toHaveClass('btn-3band', 'btn-3band-gold', 'btn-sheen');

      await user.click(goldBtn);
      expect(onClick).toHaveBeenCalledTimes(1);

      rerender(
        <Button variant="jade" onClick={onClick}>
          Xác nhận
        </Button>
      );
      const jadeBtn = screen.getByRole('button', { name: 'Xác nhận' });
      expect(jadeBtn).not.toHaveAttribute('data-keep-ink');
      expect(jadeBtn).toHaveClass('btn-3band-jade');
    });

    it('respects disabled state and does not trigger onClick', async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Button variant="vermilion" disabled onClick={onClick}>
          Xóa
        </Button>
      );

      const btn = screen.getByRole('button', { name: 'Xóa' });
      expect(btn).toBeDisabled();
      await user.click(btn);
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  describe('Panel', () => {
    it('renders title, subtitle, actions, inner thread, and 4 corner folds by default', () => {
      const { container } = render(
        <Panel
          title="Môi Trường & Model"
          subtitle="Desktop · CLI"
          actions={<Button size="sm">Cập nhật</Button>}
        >
          <div>Nội dung</div>
        </Panel>
      );

      expect(screen.getByRole('heading', { name: 'Môi Trường & Model' })).toBeInTheDocument();
      expect(screen.getByText('Desktop · CLI')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cập nhật' })).toBeInTheDocument();
      expect(screen.getByText('Nội dung')).toBeInTheDocument();

      const section = container.querySelector('section');
      expect(section).toHaveClass('paper-panel-frame', 'paper-inner-thread', 'anime-paper-surface');
      expect(container.querySelectorAll('.corner-fold')).toHaveLength(4);
    });

    it('hides thread and corner folds when disabled', () => {
      const { container } = render(
        <Panel showThread={false} showCornerFolds={false} variant="ivory">
          <span>Đơn giản</span>
        </Panel>
      );
      const section = container.querySelector('section');
      expect(section).not.toHaveClass('paper-inner-thread');
      expect(container.querySelectorAll('.corner-fold')).toHaveLength(0);
    });
  });

  describe('Modal', () => {
    it('renders into document.body via Portal and closes on Esc, backdrop click, or close button', async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();

      const { container } = render(
        <Modal open={true} onClose={onClose} title="Cài đặt" subtitle="3 nhóm cấu hình">
          <p>Nội dung hộp thoại</p>
        </Modal>
      );

      // Rendered in document.body portal, not inside render container
      expect(container.querySelector('[role="dialog"]')).toBeNull();
      const dialog = screen.getByRole('dialog');
      expect(dialog).toBeInTheDocument();
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(dialog.parentElement?.parentElement).toBe(document.body);

      // Clicking inside dialog does NOT close
      await user.click(screen.getByText('Nội dung hộp thoại'));
      expect(onClose).not.toHaveBeenCalled();

      // Clicking backdrop closes
      fireEvent.mouseDown(screen.getByTestId('modal-backdrop'));
      expect(onClose).toHaveBeenCalledTimes(1);

      // Pressing Escape closes
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(2);

      // Clicking close button closes
      await user.click(screen.getByRole('button', { name: 'Đóng hộp thoại' }));
      expect(onClose).toHaveBeenCalledTimes(3);
    });

    it('renders nothing when open is false', () => {
      render(
        <Modal open={false} onClose={() => {}} title="Ẩn">
          <p>Không hiển thị</p>
        </Modal>
      );
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  describe('Tabs', () => {
    it('switches tabs on click and via keyboard arrows', async () => {
      const user = userEvent.setup();
      function Harness() {
        const [active, setActive] = useState<'pricing' | 'audio' | 'appearance'>('pricing');
        return (
          <Tabs
            activeId={active}
            onChange={setActive}
            tabs={[
              { id: 'pricing', label: 'Bảng giá & Nguồn' },
              { id: 'audio', label: 'Âm thanh' },
              { id: 'appearance', label: 'Giao diện', icon: <Settings size={14} strokeWidth={2.2} /> },
            ]}
          />
        );
      }

      render(<Harness />);
      const pricingTab = screen.getByRole('tab', { name: 'Bảng giá & Nguồn' });
      const audioTab = screen.getByRole('tab', { name: 'Âm thanh' });
      const appearanceTab = screen.getByRole('tab', { name: 'Giao diện' });

      expect(pricingTab).toHaveAttribute('aria-selected', 'true');
      expect(pricingTab).toHaveAttribute('data-keep-ink', 'true');
      expect(audioTab).toHaveAttribute('aria-selected', 'false');

      await user.click(audioTab);
      expect(audioTab).toHaveAttribute('aria-selected', 'true');

      fireEvent.keyDown(audioTab, { key: 'ArrowRight' });
      expect(appearanceTab).toHaveAttribute('aria-selected', 'true');

      fireEvent.keyDown(appearanceTab, { key: 'Home' });
      expect(pricingTab).toHaveAttribute('aria-selected', 'true');
    });
  });

  describe('ToggleSwitch', () => {
    it('exposes role="switch" with aria-checked and toggles value', async () => {
      const user = userEvent.setup();
      function Harness() {
        const [checked, setChecked] = useState(false);
        return (
          <ToggleSwitch
            label="Khóa bảng giá"
            description="Cố định đơn giá dự toán"
            checked={checked}
            onChange={setChecked}
          />
        );
      }

      render(<Harness />);
      const toggle = screen.getByRole('switch', { name: 'Khóa bảng giá' });
      expect(toggle).toHaveAttribute('aria-checked', 'false');

      await user.click(toggle);
      expect(toggle).toHaveAttribute('aria-checked', 'true');
    });
  });

  describe('Slider', () => {
    it('renders tabular-nums readout and updates numeric value', () => {
      const onChange = vi.fn();
      render(
        <Slider
          label="Âm lượng tổng"
          min={0}
          max={100}
          step={5}
          value={65}
          valueDisplay="65%"
          onChange={onChange}
        />
      );

      const readout = screen.getByText('65%');
      expect(readout).toHaveClass('tabular-nums');

      const rangeInput = screen.getByRole('slider', { name: 'Âm lượng tổng' });
      fireEvent.change(rangeInput, { target: { value: '80' } });
      expect(onChange).toHaveBeenCalledWith(80);
    });
  });

  describe('Badge', () => {
    it('sets data-keep-ink="true" on gold variant and keeps 1.5px badge frame', () => {
      const { rerender } = render(<Badge variant="gold">x50 Gộp</Badge>);
      const goldBadge = screen.getByText('x50 Gộp');
      expect(goldBadge).toHaveAttribute('data-keep-ink', 'true');
      expect(goldBadge).toHaveClass('paper-badge-frame');

      rerender(<Badge variant="jade">OpenRouter · Vừa xong</Badge>);
      const jadeBadge = screen.getByText('OpenRouter · Vừa xong');
      expect(jadeBadge).not.toHaveAttribute('data-keep-ink');
    });
  });

  describe('Input', () => {
    it('renders label, prefix, suffix, error alert, and accepts typing', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();

      const { rerender } = render(
        <Input
          label="Tỷ giá VND"
          prefix="1 USD ="
          suffix="VND"
          value="25450"
          onChange={onChange}
        />
      );

      const input = screen.getByLabelText('Tỷ giá VND');
      expect(screen.getByText('1 USD =')).toBeInTheDocument();
      expect(screen.getByText('VND')).toBeInTheDocument();
      await user.type(input, '0');
      expect(onChange).toHaveBeenCalled();

      rerender(
        <Input
          label="Tỷ giá VND"
          value="0"
          onChange={onChange}
          error="Tỷ giá phải lớn hơn 0"
        />
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Tỷ giá phải lớn hơn 0');
      expect(screen.getByLabelText('Tỷ giá VND')).toHaveAttribute('aria-invalid', 'true');
    });
  });
});
