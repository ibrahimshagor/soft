import React, { useState, useMemo } from 'react';
import {
  X,
  Search,
  Trash2,
  Save,
  CheckCircle2,
  AlertTriangle,
  User,
  UserPlus,
  PackagePlus,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Sale, SaleItem } from '../../types';
import { formatBDT } from '../../utils/formatters';

function normalizeDigits(raw: string): string {
  return raw
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^0-9]/g, '');
}

interface EditInvoiceModalProps {
  sale: Sale | null;
  onClose: () => void;
  onSaved?: (updatedSale: Sale) => void;
}

export const EditInvoiceModal: React.FC<EditInvoiceModalProps> = ({
  sale,
  onClose,
  onSaved,
}) => {
  if (!sale) return null;

  return (
    <EditInvoiceModalContent
      key={sale.id}
      sale={sale}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
};

const EditInvoiceModalContent: React.FC<{
  sale: Sale;
  onClose: () => void;
  onSaved?: (updatedSale: Sale) => void;
}> = ({
  sale,
  onClose,
  onSaved,
}) => {
  const {
    products,
    categories,
    brands,
    countries,
    customers,
    addCustomer,
    updateSale,
    businessProfile,
    language,
  } = useApp();
  const isStockTrackingEnabled = businessProfile.enableStockTracking !== false;

  // Customer selection state
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(sale.customerId || 'walk-in');
  const [customerSearch, setCustomerSearch] = useState('');
  const [isCustomerSearchOpen, setIsCustomerSearchOpen] = useState(false);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');

  // Local state initialized with current invoice data
  const [items, setItems] = useState<SaleItem[]>(() => (Array.isArray(sale.items) ? [...sale.items] : []));
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [discountTotal, setDiscountTotal] = useState<number>(sale.discountTotal || 0);
  const [deliveryCharge, setDeliveryCharge] = useState<number>(sale.deliveryCharge || 0);
  const [taxAmount, setTaxAmount] = useState<number>(sale.taxAmount || 0);
  const [paidAmount, setPaidAmount] = useState<number>(sale.paidAmount || 0);
  const [vehicleInfo, setVehicleInfo] = useState<string>(sale.vehicleInfo || '');
  const [dueDate, setDueDate] = useState<string>(sale.dueDate || '');
  const [notes, setNotes] = useState<string>(sale.notes || '');
  const [searchPart, setSearchPart] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const selectedCustomerObj = useMemo(() => {
    if (!selectedCustomerId || selectedCustomerId === 'walk-in') return null;
    return customers.find((c) => c.id === selectedCustomerId) || null;
  }, [customers, selectedCustomerId]);

  const effectiveCustomerName = selectedCustomerObj
    ? selectedCustomerObj.name
    : selectedCustomerId === 'walk-in'
    ? 'Walk-in Customer'
    : sale.customerName;

  const isCustomerChanged = (selectedCustomerId || 'walk-in') !== (sale.customerId || 'walk-in');

  const filteredCustomers = useMemo(() => {
    if (!customerSearch.trim()) return customers.slice(0, 25);
    const q = customerSearch.toLowerCase().trim();
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          (c.whatsappNumber && c.whatsappNumber.includes(q)) ||
          (c.address && c.address.toLowerCase().includes(q))
      )
      .slice(0, 30);
  }, [customers, customerSearch]);

  // Calculations
  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.total, 0),
    [items]
  );

  const grandTotal = useMemo(
    () => Math.max(0, subtotal - discountTotal + deliveryCharge + taxAmount),
    [subtotal, discountTotal, deliveryCharge, taxAmount]
  );

  const dueAmount = useMemo(
    () => Math.max(0, grandTotal - paidAmount),
    [grandTotal, paidAmount]
  );

  // Available catalog search for adding new items to invoice
  const matchingProducts = useMemo(() => {
    if (!searchPart.trim()) return [];
    const q = searchPart.toLowerCase();
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.productCode && p.productCode.toLowerCase().includes(q)) ||
          (p.brand && p.brand.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [products, searchPart]);

  const handleCreateCustomerInline = () => {
    if (!newCustName.trim() || !newCustPhone.trim()) {
      setErrorMsg(
        language === 'bn'
          ? 'নতুন কাস্টমারের নাম এবং মোবাইল নম্বর আবশ্যক।'
          : 'Customer name and phone number are required.'
      );
      return;
    }

    const newCust = addCustomer({
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
      address: newCustAddress.trim() || undefined,
      customerType: 'Garage / Workshop',
      openingBalance: 0,
      totalPurchased: 0,
      totalPaid: 0,
      currentDue: 0,
      creditLimit: 50000,
      paymentTerms: 'Credit',
    });

    setSelectedCustomerId(newCust.id);
    setShowAddCustomer(false);
    setIsCustomerSearchOpen(false);
    setCustomerSearch('');
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    setErrorMsg('');
  };

  const handleUpdateItemQty = (productId: string, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveItem(productId);
      return;
    }

    setItems((prev) =>
      prev.map((it) => {
        if (it.productId === productId) {
          const lineTotal = newQty * it.sellingPrice - (it.discount || 0);
          return {
            ...it,
            quantity: newQty,
            total: Math.max(0, lineTotal),
          };
        }
        return it;
      })
    );
  };

  const handleManualQtyChange = (productId: string, rawVal: string) => {
    const cleaned = normalizeDigits(rawVal);
    setQtyDrafts((prev) => ({ ...prev, [productId]: cleaned }));

    if (cleaned === '') return;
    const parsed = parseInt(cleaned, 10);
    if (!isNaN(parsed) && parsed > 0) {
      handleUpdateItemQty(productId, parsed);
    }
  };

  const handleManualQtyBlur = (productId: string) => {
    setQtyDrafts((prev) => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const handleUpdateItemPrice = (productId: string, newPrice: number) => {
    const validPrice = Math.max(0, isNaN(newPrice) ? 0 : newPrice);
    setItems((prev) =>
      prev.map((it) => {
        if (it.productId === productId) {
          const lineTotal = it.quantity * validPrice - (it.discount || 0);
          return {
            ...it,
            sellingPrice: validPrice,
            total: Math.max(0, lineTotal),
          };
        }
        return it;
      })
    );
  };

  const handleRemoveItem = (productId: string) => {
    if (items.length <= 1) {
      setErrorMsg(
        language === 'bn'
          ? 'ইনভয়েসে কমপক্ষে একটি আইটেম থাকতে হবে।'
          : 'Invoice must contain at least one line item.'
      );
      return;
    }
    setItems((prev) => prev.filter((it) => it.productId !== productId));
    handleManualQtyBlur(productId);
    setErrorMsg('');
  };

  const handleAddItemToInvoice = (p: typeof products[0]) => {
    const existing = items.find((it) => it.productId === p.id);
    if (existing) {
      handleUpdateItemQty(p.id, existing.quantity + 1);
      handleManualQtyBlur(p.id);
    } else {
      const brandObj = brands.find((b) => b.id === p.brandId);
      const countryObj = countries.find((c) => c.id === p.originCountryId);
      const catObj = categories.find((c) => c.id === p.categoryId);
      const vehicleModelStr =
        p.vehicleCompatibilities && p.vehicleCompatibilities.length > 0
          ? p.vehicleCompatibilities.map((v) => `${v.brand} ${v.model}`).join(', ')
          : '';

      const newItem: SaleItem = {
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        productCode: p.productCode || '',
        quantity: 1,
        unit: p.unit,
        costPrice: p.purchasePrice,
        defaultSellingPrice: p.defaultSellingPrice,
        sellingPrice: p.defaultSellingPrice,
        discount: 0,
        total: p.defaultSellingPrice,
        brand: brandObj?.name || p.brand || '',
        condition: p.condition || 'New',
        origin: countryObj?.name || p.countryOfOrigin || '',
        category: catObj?.name || '',
        vehicleModel: vehicleModelStr,
        image: p.image,
      };

      setItems((prev) => [...prev, newItem]);
    }
    setSearchPart('');
    setErrorMsg('');
  };

  const handleSaveInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      setErrorMsg('No items in invoice.');
      return;
    }
    if (!selectedCustomerId) {
      setErrorMsg(
        language === 'bn'
          ? 'অনুগ্রহ করে একজন কাস্টমার নির্বাচন করুন অথবা ওয়াক-ইন কাস্টমার সিলেক্ট করুন।'
          : 'Please select a customer or choose Walk-in Customer.'
      );
      return;
    }

    try {
      const result = updateSale(sale.id, {
        customerId: selectedCustomerId,
        items,
        subtotal,
        discountTotal,
        deliveryCharge,
        taxAmount,
        grandTotal,
        paidAmount,
        dueDate: dueDate || undefined,
        vehicleInfo: vehicleInfo || undefined,
        notes: notes || undefined,
      });

      if (result) {
        setSuccessMsg(language === 'bn' ? 'ইনভয়েস সফলভাবে আপডেট হয়েছে!' : 'Invoice updated successfully!');
        if (onSaved) onSaved(result);
        setTimeout(() => {
          onClose();
        }, 600);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update invoice.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/80 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-3xl max-h-[94vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
          <div>
            <h3 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <span>{language === 'bn' ? 'ইনভয়েস সম্পাদনা করুন' : 'Edit Cash Memo / Invoice'}</span>
              <span className="font-mono text-amber-600 dark:text-amber-400">#{sale.invoiceNo}</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              {language === 'bn'
                ? `গ্রাহক: ${effectiveCustomerName} • তারিখ: ${new Date(sale.date).toLocaleDateString('en-GB')}`
                : `Customer: ${effectiveCustomerName} • Date: ${new Date(sale.date).toLocaleDateString('en-GB')}`}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSaveInvoice} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Customer Selector & Reassignment Section */}
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-amber-500" />
                <span>{language === 'bn' ? 'কাস্টমার পরিবর্তন / নির্বাচন করুন' : 'Change / Select Customer'}</span>
                <span className="text-[10px] text-slate-400 font-normal">
                  ({customers.length} {language === 'bn' ? 'নিবন্ধিত' : 'saved'})
                </span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setShowAddCustomer((prev) => !prev);
                  setErrorMsg('');
                }}
                className="text-xs text-amber-600 dark:text-amber-400 font-bold hover:underline flex items-center gap-1"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>
                  {showAddCustomer
                    ? language === 'bn' ? 'বাতিল' : 'Cancel'
                    : language === 'bn' ? '+ নতুন কাস্টমার' : '+ New Customer'}
                </span>
              </button>
            </div>

            {showAddCustomer ? (
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder={language === 'bn' ? 'কাস্টমার / ওয়ার্কশপের নাম *' : 'Customer / Workshop Name *'}
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white font-medium"
                  />
                  <input
                    type="text"
                    placeholder={language === 'bn' ? 'মোবাইল / হোয়াটসঅ্যাপ নম্বর *' : 'Mobile / WhatsApp *'}
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white font-medium"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder={language === 'bn' ? 'ঠিকানা (ঐচ্ছিক)' : 'Address (optional)'}
                    value={newCustAddress}
                    onChange={(e) => setNewCustAddress(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white font-medium"
                  />
                  <button
                    type="button"
                    onClick={handleCreateCustomerInline}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 shadow-xs"
                  >
                    {language === 'bn' ? 'সংরক্ষণ ও সিলেক্ট' : 'Save & Select'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={selectedCustomerId === 'walk-in'}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedCustomerId('walk-in');
                          setCustomerSearch('');
                          setIsCustomerSearchOpen(false);
                        } else {
                          setSelectedCustomerId('');
                          setIsCustomerSearchOpen(true);
                        }
                      }}
                      className="w-4 h-4 rounded text-amber-500 focus:ring-amber-400 border-slate-300 dark:border-slate-700"
                    />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {language === 'bn' ? 'ওয়াক-ইন কাস্টমার (Walk-in Customer)' : 'Walk-in Customer'}
                    </span>
                  </label>

                  {selectedCustomerId === 'walk-in' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId('');
                        setIsCustomerSearchOpen(true);
                      }}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold transition-colors"
                    >
                      {language === 'bn' ? 'ডিরেক্টরি থেকে কাস্টমার সিলেক্ট করুন' : 'Select Registered Customer'}
                    </button>
                  )}
                </div>

                {selectedCustomerId !== 'walk-in' && (
                  <div className="relative">
                    {selectedCustomerObj ? (
                      <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                            <User className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span className="truncate">{selectedCustomerObj.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
                            <span>{selectedCustomerObj.phone}</span>
                            {selectedCustomerObj.address && <span>• {selectedCustomerObj.address}</span>}
                            {selectedCustomerObj.currentDue > 0 && (
                              <span className="text-rose-600 font-bold">
                                {language === 'bn' ? 'বর্তমান বকেয়া:' : 'Current Due:'} {formatBDT(selectedCustomerObj.currentDue)}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId('');
                            setCustomerSearch('');
                            setIsCustomerSearchOpen(true);
                          }}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-slate-700 shrink-0"
                        >
                          {language === 'bn' ? 'পরিবর্তন' : 'Change'}
                        </button>
                      </div>
                    ) : (
                      <div className="relative">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                          <input
                            type="text"
                            autoFocus
                            placeholder={
                              language === 'bn'
                                ? 'কাস্টমারের নাম বা মোবাইল নম্বর লিখে খুঁজুন...'
                                : 'Search customer by name or mobile...'
                            }
                            value={customerSearch}
                            onChange={(e) => {
                              setCustomerSearch(e.target.value);
                              setIsCustomerSearchOpen(true);
                            }}
                            onFocus={() => setIsCustomerSearchOpen(true)}
                            className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-amber-500"
                          />
                          {customerSearch && (
                            <button
                              type="button"
                              onClick={() => setCustomerSearch('')}
                              className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {isCustomerSearchOpen && (
                          <div className="mt-1 max-h-44 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                            {filteredCustomers.length === 0 ? (
                              <div className="p-3 text-center text-xs text-slate-400">
                                {language === 'bn' ? 'কোনো কাস্টমার পাওয়া যায়নি।' : 'No matching customer found.'}
                              </div>
                            ) : (
                              filteredCustomers.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCustomerId(c.id);
                                    setIsCustomerSearchOpen(false);
                                    setCustomerSearch('');
                                    setErrorMsg('');
                                  }}
                                  className="w-full text-left p-2 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center justify-between text-xs transition-colors"
                                >
                                  <div>
                                    <div className="font-bold text-slate-900 dark:text-white">{c.name}</div>
                                    <div className="text-[10px] text-slate-400">
                                      {c.phone} {c.address ? `• ${c.address}` : ''}
                                    </div>
                                  </div>
                                  {c.currentDue > 0 && (
                                    <span className="text-[10px] font-black text-rose-600 bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 rounded">
                                      {language === 'bn' ? 'বকেয়া:' : 'Due:'} {formatBDT(c.currentDue)}
                                    </span>
                                  )}
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {isCustomerChanged && selectedCustomerId && (
                  <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] font-semibold text-blue-800 dark:text-blue-200">
                    {language === 'bn'
                      ? `কাস্টমার পরিবর্তিত হবে: "${sale.customerName}" → "${effectiveCustomerName}"। সেভ করলে কাস্টমারের বকেয়া ও লেজার হিসাব স্বয়ংক্রিয়ভাবে আপডেট হয়ে যাবে।`
                      : `Customer will change: "${sale.customerName}" → "${effectiveCustomerName}". Customer ledger & due balances will automatically reconcile on save.`}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Quick Add Product to Existing Invoice */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
            <label className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <PackagePlus className="w-3.5 h-3.5 text-amber-500" />
              <span>{language === 'bn' ? 'ইনভয়েসে নতুন পার্টস যোগ করুন' : 'Add New Item to This Invoice'}</span>
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchPart}
                onChange={(e) => setSearchPart(e.target.value)}
                placeholder={
                  language === 'bn'
                    ? 'যোগ করতে পার্টসের নাম, কোড বা SKU টাইপ করুন...'
                    : 'Search part by name, code or SKU to add...'
                }
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
              />
            </div>

            {matchingProducts.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 max-h-36 overflow-y-auto">
                {matchingProducts.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => handleAddItemToInvoice(p)}
                    className="p-2 flex items-center justify-between hover:bg-amber-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200">{p.name}</div>
                      <div className="text-[10px] text-slate-400">
                        SKU: {p.sku} • {isStockTrackingEnabled ? `স্টক: ${p.currentStock} ${p.unit}` : 'স্টক হিসাব অফ'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-amber-600 dark:text-amber-400">{formatBDT(p.defaultSellingPrice)}</span>
                      <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-bold text-[10px]">+ Add</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Line Items List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between font-bold text-slate-700 dark:text-slate-300">
              <span>{language === 'bn' ? 'বিলভুক্ত পার্টস তালিকা' : 'Invoice Line Items'} ({items.length})</span>
              <span className="text-[11px] text-slate-400">
                {language === 'bn' ? 'পরিমাণ ও রেট সরাসরি লিখে পরিবর্তন করতে পারবেন' : 'Type quantity and selling price directly'}
              </span>
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto pr-1 divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((item, idx) => (
                <div
                  key={item.productId + '-' + idx}
                  className="pt-2 pb-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {item.productName}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      SKU: {item.sku} {item.brand ? `• ${item.brand}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    {/* Unit Price */}
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-400">৳:</span>
                      <input
                        type="number"
                        min="0"
                        value={item.sellingPrice}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => handleUpdateItemPrice(item.productId, parseFloat(e.target.value) || 0)}
                        className="w-20 px-1.5 py-1 text-right font-black border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                      />
                    </div>

                    {/* Direct Manual Quantity Input */}
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-400">{language === 'bn' ? 'পিস:' : 'Qty:'}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        value={qtyDrafts[item.productId] !== undefined ? qtyDrafts[item.productId] : String(item.quantity)}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => handleManualQtyChange(item.productId, e.target.value)}
                        onBlur={() => handleManualQtyBlur(item.productId)}
                        className="w-16 text-center font-black text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-white py-1 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        title={language === 'bn' ? 'পরিমাণ হাতে লিখুন' : 'Type quantity manually'}
                      />
                    </div>

                    {/* Total */}
                    <div className="w-20 text-right font-black text-slate-900 dark:text-white">
                      {formatBDT(item.total)}
                    </div>

                    {/* Delete */}
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(item.productId)}
                      className="p-1 text-slate-400 hover:text-rose-500 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Vehicle & Remarks */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                {language === 'bn' ? 'গাড়ির নম্বর / মডেল' : 'Vehicle Reg / Model'}
              </label>
              <input
                type="text"
                value={vehicleInfo}
                onChange={(e) => setVehicleInfo(e.target.value)}
                placeholder="e.g. Dhaka Metro GA 11-2233"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                {language === 'bn' ? 'পরিশোধের শেষ তারিখ (বাকির জন্য)' : 'Payment Due Date'}
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
              {language === 'bn' ? 'নোট / ওয়ারেন্টি বিবরণ' : 'Invoice Notes / Warranty Terms'}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. 6 Months warranty on alternator"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
          </div>

          {/* Financial Calculation Area */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
            <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
              <span>Subtotal:</span>
              <span className="font-bold text-slate-900 dark:text-white">{formatBDT(subtotal)}</span>
            </div>

            <div className="flex justify-between items-center">
              <span className="text-slate-600 dark:text-slate-400">Discount (৳):</span>
              <input
                type="number"
                min="0"
                value={discountTotal}
                onChange={(e) => setDiscountTotal(parseFloat(e.target.value) || 0)}
                className="w-24 px-2 py-0.5 text-right font-bold border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
              />
            </div>

            <div className="flex justify-between items-center">
              <span className="text-slate-600 dark:text-slate-400">
                {language === 'bn' ? 'ডেলিভারি খরচ (৳):' : 'Delivery Charge (৳):'}
              </span>
              <input
                type="number"
                min="0"
                value={deliveryCharge}
                onChange={(e) => setDeliveryCharge(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-24 px-2 py-0.5 text-right font-bold border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
              />
            </div>

            <div className="flex justify-between items-center">
              <span className="text-slate-600 dark:text-slate-400">Tax / VAT (৳):</span>
              <input
                type="number"
                min="0"
                value={taxAmount}
                onChange={(e) => setTaxAmount(parseFloat(e.target.value) || 0)}
                className="w-24 px-2 py-0.5 text-right font-bold border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
              />
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between items-baseline font-black">
              <span className="text-sm text-slate-900 dark:text-white">Grand Total:</span>
              <span className="text-base text-amber-600 dark:text-amber-400">{formatBDT(grandTotal)}</span>
            </div>

            <div className="flex justify-between items-center pt-1">
              <span className="font-bold text-emerald-600 dark:text-emerald-400">Paid Amount (৳):</span>
              <input
                type="number"
                min="0"
                value={paidAmount}
                onChange={(e) => setPaidAmount(parseFloat(e.target.value) || 0)}
                className="w-28 px-2 py-1 text-right font-black border border-emerald-300 dark:border-emerald-700 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs"
              />
            </div>

            <div className="flex justify-between items-center pt-1 font-black text-rose-600 dark:text-rose-400">
              <span>Remaining Due:</span>
              <span>{formatBDT(dueAmount)}</span>
            </div>
          </div>

          {/* Footer action buttons */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>

            <button
              type="submit"
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black shadow-sm active:scale-95 transition-all"
            >
              <Save className="w-4 h-4" />
              <span>{language === 'bn' ? 'পরিবর্তন সংরক্ষণ করুন' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
