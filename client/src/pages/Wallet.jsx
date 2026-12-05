import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import {
  FiPlus,
  FiCreditCard,
  FiDollarSign,
  FiArrowDownCircle,
  FiArrowUpCircle,
  FiTrash2,
  FiStar,
  FiCheck,
  FiClock,
  FiX,
  FiDownload
} from '../icons/fi';
import { SiBitcoin, SiEthereum } from 'react-icons/si';
import { BsBank2 } from 'react-icons/bs';
import useStore from '../store/useStore';
import { useCurrency } from '../contexts/CurrencyContext';
import { rewriteAmounts } from '../utils/formatAmount';
import {
  getWalletBalance,
  getPaymentMethods,
  addUpiMethod,
  addCryptoMethod,
  addBankMethod,
  setPrimaryPaymentMethod,
  deletePaymentMethod,
  getDepositConfig,
  getMyDeposits,
  cancelDeposit,
  getWithdrawals
} from '../services/api';
import usePageTitle from '../hooks/usePageTitle';
import WalletShell, { SHEET_TABS, DESKTOP_ONLY_TABS } from '../components/WalletShell';
import BottomSheet from '../components/BottomSheet';
import WalletAnalytics from '../components/WalletAnalytics';
import { WithdrawSection } from './Withdraw';
import { DepositSection, depositRow } from './Deposit';
import { EmptyState, HistoryTable, withdrawalDestination } from '../components/WalletUI';

import { BrandWatermark } from '../components/BrandLogo';
const CRYPTO_TYPES = [
  { value: 'BTC', label: 'Bitcoin (BTC)', icon: SiBitcoin },
  { value: 'ETH', label: 'Ethereum (ETH)', icon: SiEthereum },
  { value: 'USDT', label: 'Tether (USDT)', icon: FiDollarSign },
  { value: 'BNB', label: 'BNB', icon: FiDollarSign },
  { value: 'SOL', label: 'Solana (SOL)', icon: FiDollarSign },
  { value: 'OTHER', label: 'Other', icon: FiDollarSign },
];


function Wallet() {
  usePageTitle('Wallet');

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { updateBalance } = useStore();
  const { selectedCurrency, formatCurrency } = useCurrency();

  // The active section lives in the URL (?tab=), so links from other pages,
  // the sidebar and the browser back button all land on the right section.
  const TAB_IDS = ['buy', 'withdraw', 'deposits', 'withdrawals', 'methods', 'analytics'];
  const requestedTab = TAB_IDS.includes(searchParams.get('tab')) ? searchParams.get('tab') : null;

  // Below lg there is no Deposit / Withdraw section: those open in a bottom
  // sheet over the matching history list. ?tab=buy / ?tab=withdraw links from
  // other pages still work: on a phone they open the sheet.
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1023.98px)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023.98px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const activeTab = isMobile
    ? (requestedTab && !DESKTOP_ONLY_TABS.includes(requestedTab) ? requestedTab : 'deposits')
    : requestedTab || 'buy';
  const sheetTab = isMobile && SHEET_TABS.includes(activeTab) ? activeTab : null;
  const contentTab = sheetTab === 'buy' ? 'deposits' : sheetTab === 'withdraw' ? 'withdrawals' : activeTab;
  const closeSheet = useCallback(
    () => navigate(`/wallet?tab=${contentTab}`, { replace: true }),
    [navigate, contentTab]
  );
  const [loading, setLoading] = useState(true);
  const [balance, setBalance] = useState({ balance: 0, totalSpent: 0, totalEarned: 0 });
  // Admin-set deposit options: { minAmount, maxAmount, presets[] }
  const [depositConfig, setDepositConfig] = useState(null);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [deposits, setDeposits] = useState([]);
  const [cancellingId, setCancellingId] = useState(null);

  // Modal states
  const [showAddPayment, setShowAddPayment] = useState(false);
  const [paymentType, setPaymentType] = useState('bank');
  // Form states
  const [upiForm, setUpiForm] = useState({ upi_id: '', label: '' });
  const [cryptoForm, setCryptoForm] = useState({ wallet_address: '', wallet_type: 'BTC', label: '' });
  const [bankForm, setBankForm] = useState({
    bank_name: '', account_number: '', ifsc_code: '', account_holder: '', label: ''
  });

  // Analytics states

  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  // silent: refresh in place (no full-page spinner), e.g. after a withdrawal.
  const fetchData = async (silent = false) => {
    if (!silent) setLoading(true);
    // Each endpoint is fetched independently — a single failure (e.g. a
    // backend route that errors out) must not blank out the rest of the
    // wallet, since they're rendered in different tabs. Without this guard,
    // a bad /wallet/deposits or /wallet/withdrawals call would also wipe out
    // the other tabs. (Analytics loads its own data.)
    const results = await Promise.allSettled([
      getWalletBalance(),
      getDepositConfig(),
      getPaymentMethods(),
      getWithdrawals(),
      getMyDeposits(),
    ]);

    const [balanceRes, configRes, methodsRes, withdrawalsRes, depositsRes] = results;

    if (balanceRes.status === 'fulfilled')      setBalance(balanceRes.value.data.data);
    if (configRes.status === 'fulfilled')       setDepositConfig(configRes.value.data.data);
    if (methodsRes.status === 'fulfilled')      setPaymentMethods(methodsRes.value.data.data);
    if (withdrawalsRes.status === 'fulfilled')  setWithdrawals(withdrawalsRes.value.data.data.withdrawals || []);
    if (depositsRes.status === 'fulfilled')     setDeposits(depositsRes.value.data.data.deposits || []);

    const failed = results
      .map((r, i) => ({ r, name: ['balance','deposit options','methods','withdrawals','deposits'][i] }))
      .filter(({ r }) => r.status === 'rejected');
    if (failed.length) {
      console.error('[Wallet] partial fetch failure:', failed.map(({ r, name }) => `${name}: ${r.reason?.message || r.reason}`));
      toast.error(`Some wallet data couldn't load (${failed.map(f => f.name).join(', ')})`);
    }

    setLoading(false);
  };


  const handleCancelDeposit = async (id) => {
    setCancellingId(id);
    try {
      await cancelDeposit(id);
      toast.success('Deposit cancelled');
      fetchData(true);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not cancel this deposit');
    } finally {
      setCancellingId(null);
    }
  };

  const handleAddUpi = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await addUpiMethod(upiForm.upi_id, upiForm.label);
      toast.success('UPI added successfully');
      setUpiForm({ upi_id: '', label: '' });
      setShowAddPayment(false);
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to add UPI');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddCrypto = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await addCryptoMethod(cryptoForm.wallet_address, cryptoForm.wallet_type, cryptoForm.label);
      toast.success('Crypto wallet added successfully');
      setCryptoForm({ wallet_address: '', wallet_type: 'BTC', label: '' });
      setShowAddPayment(false);
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to add crypto wallet');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBank = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await addBankMethod(bankForm);
      toast.success('Bank account added successfully');
      setBankForm({ bank_name: '', account_number: '', ifsc_code: '', account_holder: '', label: '' });
      setShowAddPayment(false);
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to add bank account');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetPrimary = async (id) => {
    try {
      await setPrimaryPaymentMethod(id);
      toast.success('Primary method updated');
      fetchData();
    } catch (error) {
      toast.error('Failed to update primary method');
    }
  };

  const handleDeleteMethod = async (id) => {
    if (!confirm('Are you sure you want to delete this payment method?')) return;
    try {
      await deletePaymentMethod(id);
      toast.success('Payment method deleted');
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to delete');
    }
  };

  const getStatusBadge = (status) => {
    const styles = {
      pending: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
      awaiting_approval: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
      approved: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
      completed: 'bg-green-500/20 text-green-400 border-green-500/30',
      rejected: 'bg-red-500/20 text-red-400 border-red-500/30',
      failed: 'bg-red-500/20 text-red-400 border-red-500/30',
      refunded: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
    };
    const icons = {
      pending: FiClock,
      awaiting_approval: FiClock,
      approved: FiCheck,
      completed: FiCheck,
      rejected: FiX,
      failed: FiX,
      refunded: FiArrowDownCircle,
    };
    const labels = {
      pending: 'Pending',
      awaiting_approval: 'Awaiting Approval',
      approved: 'Approved',
      completed: 'Completed',
      rejected: 'Rejected',
      failed: 'Failed',
      refunded: 'Refunded',
    };
    const Icon = icons[status] || FiClock;
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs border ${styles[status] || styles.pending}`}>
        <Icon className="w-3 h-3" />
        {labels[status] || status.charAt(0).toUpperCase() + status.slice(1).replace('_', ' ')}
      </span>
    );
  };

  const getPaymentIcon = (type) => {
    switch (type) {
      case 'upi': return <FiCreditCard className="w-5 h-5" />;
      case 'crypto': return <SiBitcoin className="w-5 h-5" />;
      case 'bank': return <BsBank2 className="w-5 h-5" />;
      default: return <FiCreditCard className="w-5 h-5" />;
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="w-12 h-12 border-3 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const SECTION_META = {
    buy: { subtitle: 'Pay by UPI, bank transfer or crypto, then submit your payment reference.' },
    withdraw: { subtitle: `Withdrawable: ${formatCurrency(parseFloat(balance.balance) || 0)}` },
    deposits: { subtitle: `${deposits.length} deposit${deposits.length === 1 ? '' : 's'}` },
    withdrawals: { subtitle: `${withdrawals.length} withdrawal${withdrawals.length === 1 ? '' : 's'}` },
    methods: {
      subtitle: 'Where your withdrawals are paid out.',
      action: (
        <button
          onClick={() => setShowAddPayment(true)}
          className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-accent px-4 text-sm font-semibold text-dark-900 hover:brightness-110"
        >
          <FiPlus className="h-4 w-4" /> Add method
        </button>
      ),
    },
    analytics: { subtitle: 'How you play and how money moves through your wallet.' },
  };
  const meta = SECTION_META[contentTab] || {};

  return (
    <>
    <WalletShell active={contentTab} balance={balance} subtitle={meta.subtitle} action={meta.action}>
      {/* Tab Content */}
      <AnimatePresence mode="wait">
        {/* Buy Tab */}
        {contentTab === 'buy' && (
          <motion.div
            key="buy"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-4"
          >
          <DepositSection
            config={depositConfig}
            deposits={deposits}
            onRefresh={() => fetchData(true)}
            onCancel={handleCancelDeposit}
            cancellingId={cancellingId}
          />
          </motion.div>
        )}

        {/* Withdraw Tab */}
        {contentTab === 'withdraw' && (
          <motion.div
            key="withdraw"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <WithdrawSection
              balance={balance}
              setBalance={setBalance}
              paymentMethods={paymentMethods}
              withdrawals={withdrawals}
              onRefresh={() => fetchData(true)}
            />
          </motion.div>
        )}

        {/* Deposits Tab */}
        {contentTab === 'deposits' && (
          <motion.div
            key="deposits"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            {deposits.length === 0 ? (
              <EmptyState
                icon={FiDownload}
                title="No deposits yet"
                text="Make a deposit to see your history here."
                action={{ label: 'Deposit now', onClick: () => navigate('/wallet?tab=buy') }}
              />
            ) : (
              <HistoryTable
                columns={['Date', 'Amount', 'Method', 'Reference', 'Status']}
                rows={deposits.map((d) => depositRow(d, { formatCurrency, onCancel: handleCancelDeposit, cancellingId }))}
              />
            )}
          </motion.div>
        )}

        {/* Withdrawals Tab */}
        {contentTab === 'withdrawals' && (
          <motion.div
            key="withdrawals"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            {withdrawals.length === 0 ? (
              <EmptyState
                icon={FiArrowUpCircle}
                title="No withdrawals yet"
                text="Your withdrawal requests will appear here."
                action={{ label: 'Withdraw funds', onClick: () => navigate('/wallet?tab=withdraw') }}
              />
            ) : (
              <HistoryTable
                columns={['Date', 'Amount', 'Reference', 'Paid to', 'Status']}
                rows={withdrawals.map((w) => ({
                  key: w.id,
                  icon: <FiArrowUpCircle className="h-4 w-4 text-amber-400" />,
                  date: w.created_at,
                  primary: `−${formatCurrency(parseFloat(w.amount))}`,
                  secondary: `#${w.id}`,
                  detail: withdrawalDestination(w),
                  status: getStatusBadge(w.status),
                  note: w.admin_note,
                }))}
              />
            )}
          </motion.div>
        )}

        {/* Methods Tab */}
        {contentTab === 'methods' && (
          <motion.div
            key="methods"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-4"
          >
            {paymentMethods.length === 0 ? (
              <div className="relative isolate text-center py-12 bg-dark-600/60 rounded-3xl border border-white/[0.06]">
                <BrandWatermark />
                <FiCreditCard className="w-12 h-12 text-gray-600 mx-auto mb-3" />
                <p className="text-gray-400">No payment methods added yet</p>
                <button
                  onClick={() => setShowAddPayment(true)}
                  className="mt-4 text-accent hover:underline"
                >
                  Add your first payment method
                </button>
              </div>
            ) : (
              <div className="grid gap-3 xl:grid-cols-2">
                {paymentMethods.map((method) => (
                  <div
                    key={method.id}
                    className={`flex items-center justify-between p-4 rounded-xl border transition-all ${
                      method.is_primary
                        ? 'bg-accent/10 border-accent/30'
                        : 'bg-dark-700 border-dark-600'
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 rounded-lg flex items-center justify-center ${
                        method.type === 'upi' ? 'bg-purple-500/20 text-purple-400' :
                        method.type === 'crypto' ? 'bg-orange-500/20 text-orange-400' :
                        'bg-blue-500/20 text-blue-400'
                      }`}>
                        {getPaymentIcon(method.type)}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-white">{method.label}</p>
                          {method.is_primary && (
                            <span className="px-2 py-0.5 bg-accent/20 text-accent text-xs rounded-full">Primary</span>
                          )}
                        </div>
                        <p className="text-sm text-gray-400">
                          {method.type === 'upi' && method.upi_id}
                          {method.type === 'crypto' && `${method.wallet_type} - ${method.wallet_address.slice(0, 10)}...${method.wallet_address.slice(-6)}`}
                          {method.type === 'bank' && `${method.bank_name} - ****${method.account_number.slice(-4)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!method.is_primary && (
                        <button
                          onClick={() => handleSetPrimary(method.id)}
                          className="p-2 text-gray-400 hover:text-accent rounded-lg hover:bg-dark-600 transition-colors"
                          title="Set as primary"
                        >
                          <FiStar className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => handleDeleteMethod(method.id)}
                        className="p-2 text-gray-400 hover:text-red-400 rounded-lg hover:bg-dark-600 transition-colors"
                        title="Delete"
                      >
                        <FiTrash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}

        {/* Analytics Tab */}
        {contentTab === 'analytics' && (
          <motion.div
            key="analytics"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
          >
            <WalletAnalytics />
          </motion.div>
        )}

      </AnimatePresence>
    </WalletShell>

      {/* Phones / tablets: Deposit and Withdraw in a bottom sheet */}
      <BottomSheet
        open={!!sheetTab}
        title={sheetTab === 'withdraw' ? 'Withdraw' : 'Deposit'}
        subtitle={sheetTab ? SECTION_META[sheetTab]?.subtitle : null}
        onClose={closeSheet}
      >
        {sheetTab === 'buy' && (
          <DepositSection
            config={depositConfig}
            deposits={deposits}
            onRefresh={() => fetchData(true)}
            onCancel={handleCancelDeposit}
            cancellingId={cancellingId}
            showRecent={false}
            onDone={closeSheet}
          />
        )}
        {sheetTab === 'withdraw' && (
          <WithdrawSection
            balance={balance}
            setBalance={setBalance}
            paymentMethods={paymentMethods}
            withdrawals={withdrawals}
            onRefresh={() => fetchData(true)}
            showRecent={false}
            onDone={closeSheet}
          />
        )}
      </BottomSheet>

      {/* Add Payment Method Modal */}
      <AnimatePresence>
        {showAddPayment && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={() => setShowAddPayment(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-dark-800 rounded-2xl border border-dark-600 p-5 w-full max-w-md"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center mb-5">
                <h3 className="text-xl font-semibold text-white">Add Payment Method</h3>
                <button
                  onClick={() => setShowAddPayment(false)}
                  className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-dark-700"
                >
                  <FiX className="w-5 h-5" />
                </button>
              </div>

              <div className="flex gap-2 mb-5">
                {[
                  { id: 'bank', label: 'Bank', icon: BsBank2 },
                  { id: 'upi', label: 'UPI', icon: FiCreditCard },
                  { id: 'crypto', label: 'Crypto', icon: SiBitcoin },
                ].map((type) => (
                  <button
                    key={type.id}
                    onClick={() => !type.disabled && setPaymentType(type.id)}
                    disabled={type.disabled}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-all ${
                      type.disabled
                        ? 'bg-dark-700 text-gray-600 cursor-not-allowed opacity-50'
                        : paymentType === type.id
                        ? 'bg-accent text-dark-900'
                        : 'bg-dark-700 text-gray-400 hover:text-white'
                    }`}
                  >
                    <type.icon className="w-4 h-4" />
                    {type.label}
                  </button>
                ))}
              </div>

              {paymentType === 'upi' && (
                <form onSubmit={handleAddUpi} className="space-y-4">
                  <div>
                    <label className="block text-sm text-gray-400 mb-1">UPI ID</label>
                    <input
                      type="text"
                      value={upiForm.upi_id}
                      onChange={(e) => setUpiForm({ ...upiForm, upi_id: e.target.value })}
                      className="input-premium w-full"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-premium w-full py-3"
                  >
                    {submitting ? 'Adding...' : 'Add UPI'}
                  </button>
                </form>
              )}

              {paymentType === 'crypto' && (
                <form onSubmit={handleAddCrypto} className="space-y-4">
                  <div>
                    <label className="block text-sm text-gray-400 mb-1">Wallet Type</label>
                    <select
                      value={cryptoForm.wallet_type}
                      onChange={(e) => setCryptoForm({ ...cryptoForm, wallet_type: e.target.value })}
                      className="input-premium w-full"
                    >
                      {CRYPTO_TYPES.map((type) => (
                        <option key={type.value} value={type.value}>{type.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm text-gray-400 mb-1">Wallet Address</label>
                    <input
                      type="text"
                      value={cryptoForm.wallet_address}
                      onChange={(e) => setCryptoForm({ ...cryptoForm, wallet_address: e.target.value })}
                      className="input-premium w-full"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-premium w-full py-3"
                  >
                    {submitting ? 'Adding...' : 'Add Wallet'}
                  </button>
                </form>
              )}

              {paymentType === 'bank' && (
                <form onSubmit={handleAddBank} className="space-y-4">
                  <div>
                    <label className="block text-sm text-gray-400 mb-1">Account Holder Name</label>
                    <input
                      type="text"
                      value={bankForm.account_holder}
                      onChange={(e) => setBankForm({ ...bankForm, account_holder: e.target.value })}
                      className="input-premium w-full"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-400 mb-1">Account Number</label>
                    <input
                      type="text"
                      value={bankForm.account_number}
                      onChange={(e) => setBankForm({ ...bankForm, account_number: e.target.value })}
                      className="input-premium w-full"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm text-gray-400 mb-1">IFSC Code</label>
                    <input
                      type="text"
                      value={bankForm.ifsc_code}
                      onChange={(e) => setBankForm({ ...bankForm, ifsc_code: e.target.value.toUpperCase() })}
                      className="input-premium w-full"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-premium w-full py-3"
                  >
                    {submitting ? 'Adding...' : 'Add Bank Account'}
                  </button>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </>
  );
}

export default Wallet;
