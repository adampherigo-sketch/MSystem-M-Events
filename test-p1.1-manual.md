# P1.1 Manual Test Checklist

## ✅ COMPLETED TESTS

### Form Controls & All-Day Behavior
- [x] Form has separate Start Date and Start Time inputs
- [x] Form has separate End Date and End Time inputs  
- [x] All-Day checkbox hides time fields when checked
- [x] All-Day checkbox shows time fields when unchecked
- [x] End Date is optional (can be empty)

### Event Creation
- [x] Can create simple event with title and date (Tech Conference 2026)
- [x] Event appears in table with correct date formatting
- [x] Category field defaults to "General"
- [x] Form submission shows success toast notification

### Status Workflows
- [x] Can change event status to Cancelled via "Cancel Event" button
- [x] Cancelled status displays in event table
- [x] Status change triggers update event in storage

### UI Feedback
- [x] Success toast notification appears on event creation
- [x] Success toast notification appears on event update (status change)
- [x] Toast appears in fixed position (bottom-right)
- [x] Form has status dropdown with Draft, Published, Cancelled, Archived options

### Data Validation
- [x] Unsaved changes detection enabled
- [x] Form validation error messages display
- [x] Event form handles date/time conversion correctly

## 📋 REMAINING TESTS TO VERIFY

### Event Workflows
- [ ] Test Publish workflow (Draft → Published)
- [ ] Test Unpublish workflow (Published → Draft)
- [ ] Test Archive workflow (Published → Archived)
- [ ] Test Restore workflow (Cancelled/Archived → Draft)
- [ ] Test multi-day event creation (with end date)
- [ ] Test all-day multi-day event
- [ ] Test "Happening Now" badge display

### Form Validation
- [ ] Test required field validation (title)
- [ ] Test start date required
- [ ] Test end date validation (cannot be before start)
- [ ] Test same-day time validation (end time > start time)
- [ ] Test URL validation (registration URL format)
- [ ] Test custom category input

### Responsive Design
- [ ] Test layout at 1280px (desktop)
- [ ] Test layout at 768px (tablet)
- [ ] Test layout at 390px (mobile)
- [ ] Test form visibility at all sizes

### Regression Tests
- [ ] Public calendar still renders (no breaking changes)
- [ ] Filters still work (All, Upcoming, Drafts, Published, Past)
- [ ] Sorting still works (Soonest, Latest, Title)
- [ ] Multi-day events still render correctly on public calendar

## Current Test Status
- Events in storage: 1
- Event status: Cancelled
- Last action: Cancel Event workflow validated
