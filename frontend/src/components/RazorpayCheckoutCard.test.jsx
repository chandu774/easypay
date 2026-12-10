import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RazorpayCheckoutCard from './RazorpayCheckoutCard'

describe('RazorpayCheckoutCard', () => {
  afterEach(() => {
    cleanup()
  })

  const baseJob = {
    jobId: 'EWP-TEST99',
    originalFilename: 'notes.pdf',
    paymentStatus: 'PENDING',
    printStatus: 'Awaiting Payment',
  }

  it('displays booking ID, print details, final amount, PENDING status, and Pay Now button', () => {
    const onPayNow = vi.fn()
    render(
      <MemoryRouter>
        <RazorpayCheckoutCard
          job={baseJob}
          totalPrice={12}
          selectedPagesCount={3}
          copies={2}
          orientation="portrait"
          sides="single"
          busyState="idle"
          paymentError=""
          dismissMessage=""
          onPayNow={onPayNow}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('EWP-TEST99')).toBeInTheDocument()
    expect(screen.getByText('PENDING')).toBeInTheDocument()
    expect(screen.getByText('notes.pdf')).toBeInTheDocument()
    expect(screen.getByText('₹12.00')).toBeInTheDocument()

    const payBtn = screen.getByRole('button', { name: /Pay Now · ₹12\.00/i })
    fireEvent.click(payBtn)
    expect(onPayNow).toHaveBeenCalledTimes(1)
  })

  it('prevents duplicate submissions while creating order or verifying', () => {
    render(
      <MemoryRouter>
        <RazorpayCheckoutCard
          job={baseJob}
          totalPrice={12}
          selectedPagesCount={3}
          copies={2}
          orientation="portrait"
          sides="single"
          busyState="creating"
          paymentError=""
          dismissMessage=""
          onPayNow={vi.fn()}
        />
      </MemoryRouter>,
    )

    const button = screen.getByRole('button', { name: /Creating Razorpay order/i })
    expect(button).toBeDisabled()
  })

  it('shows failure/dismissal messages and Retry Payment button without fake success', () => {
    render(
      <MemoryRouter>
        <RazorpayCheckoutCard
          job={{ ...baseJob, paymentStatus: 'FAILED' }}
          totalPrice={12}
          selectedPagesCount={3}
          copies={2}
          orientation="portrait"
          sides="single"
          busyState="idle"
          paymentError="Test card declined"
          dismissMessage=""
          onPayNow={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('FAILED')).toBeInTheDocument()
    expect(screen.getByText('Test card declined')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Retry Payment/i })).toBeInTheDocument()
    expect(screen.queryByText(/Payment verified/i)).not.toBeInTheDocument()
  })

  it('shows verified success details only when backend marks booking PAID', () => {
    render(
      <MemoryRouter>
        <RazorpayCheckoutCard
          job={{
            ...baseJob,
            paymentStatus: 'PAID',
            printStatus: 'QUEUED',
            queuePosition: 1,
            razorpayOrderId: 'order_test_1',
            razorpayPaymentId: 'pay_test_1',
            paymentVerifiedAt: '2026-12-10T02:00:00.000Z',
          }}
          totalPrice={12}
          selectedPagesCount={3}
          copies={2}
          orientation="portrait"
          sides="single"
          busyState="idle"
          paymentError=""
          dismissMessage=""
          onPayNow={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('PAID')).toBeInTheDocument()
    expect(screen.getByText(/Payment verified/i)).toBeInTheDocument()
    expect(screen.getByText('pay_test_1')).toBeInTheDocument()
    expect(screen.getByText('order_test_1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Track live print queue/i })).toBeInTheDocument()
  })
})
