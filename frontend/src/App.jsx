import { Route, Routes } from 'react-router-dom'
import StudentHome from './pages/StudentHome'
import PrintWorkspace from './pages/PrintWorkspace'
import PaymentResult from './pages/PaymentResult'
import PrintQueue from './pages/PrintQueue'
import AdminLogin from './pages/AdminLogin'
import AdminLayout from './components/AdminLayout'
import AdminSection from './pages/AdminSection'

function App() {
  return (
    <Routes>
      <Route path="/" element={<StudentHome />} />
      <Route path="/print" element={<PrintWorkspace />} />
      <Route path="/payment-result" element={<PaymentResult />} />
      <Route path="/queue" element={<PrintQueue />} />
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<AdminSection section="dashboard" />} />
        <Route path="jobs" element={<AdminSection section="jobs" />} />
        <Route path="payments" element={<AdminSection section="payments" />} />
        <Route path="printer" element={<AdminSection section="printer" />} />
        <Route path="settings" element={<AdminSection section="settings" />} />
        <Route path="reports" element={<AdminSection section="reports" />} />
        <Route path="qr" element={<AdminSection section="qr" />} />
        <Route path="notifications" element={<AdminSection section="notifications" />} />
      </Route>
    </Routes>
  )
}

export default App
