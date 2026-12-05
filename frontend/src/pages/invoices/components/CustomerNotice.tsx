import type { CustomerProblem } from '../../../utils/typedLedgerMatch';
import { addCustomerButtonLabel, ambiguousCustomerMessage, lookupFailedCustomerMessage, unsavedCustomerMessage } from '../composerProblems';

type CustomerNoticeProps = {
  /** The box's id (`invoice-ledger`): the block is `<id>-error`. */
  boxId: string;
  problem: CustomerProblem;
  /** "Customer" or "supplier", lower case, for the words. */
  noun: string;
  /** What the empty box says. */
  missingMessage: string;
  /** "Add … as a new customer": opens the add sheet with the typed name. */
  onAdd: (name: string) => void;
  /** Clicking the message focuses the box and opens its list. */
  onFocusBox: () => void;
};

/**
 * What the Customer (or Supplier) field says after a refused Create invoice
 * (#1252). An empty box says what it always said. A typed name that isn't saved
 * gets its text and an "Add … as a new customer" button in the same error, and
 * one that is part of several gets "Pick one: …". Clicking the message focuses
 * the box (the button does its own thing). Says nothing while the server is
 * still asked about the name (an empty, hidden element keeps the box's
 * aria-describedby target).
 */
export default function CustomerNotice({ boxId, problem, noun, missingMessage, onAdd, onFocusBox }: CustomerNoticeProps) {
  /* The box points at `<id>-error` while it has an error, so the target stays (empty and hidden) while the server is asked. */
  if (problem.kind === 'customer-pending') return <small id={`${boxId}-error`} hidden />;
  const className = 'field-error field-error--block field-error--clickable';
  if (problem.kind === 'customer') {
    return <small id={`${boxId}-error`} className={className} role="alert" onClick={onFocusBox}>{missingMessage}</small>;
  }
  if (problem.kind === 'customer-ambiguous') {
    return <small id={`${boxId}-error`} className={className} role="alert" onClick={onFocusBox}>{ambiguousCustomerMessage(problem.name, problem.count, noun)}</small>;
  }
  if (problem.kind === 'customer-lookup-failed') {
    return <small id={`${boxId}-error`} className={className} role="alert" onClick={onFocusBox}>{lookupFailedCustomerMessage(problem.name)}</small>;
  }
  return (
    <small id={`${boxId}-error`} className={className} role="alert" onClick={onFocusBox}>
      {unsavedCustomerMessage(problem.name)}{' '}
      <button
        id={`${boxId}-fix`}
        type="button"
        className="link-button field-error__fix"
        onClick={(event) => { event.stopPropagation(); onAdd(problem.name); }}
      >
        {addCustomerButtonLabel(problem.name, noun)}
      </button>
    </small>
  );
}
