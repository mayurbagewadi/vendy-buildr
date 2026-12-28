import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { RefreshCw, Package, Clock, CheckCircle2, XCircle, Download, Eye, Edit, Truck, Ban, AlertTriangle, ArrowUpCircle, Loader2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import * as XLSX from 'xlsx';
import { OrderDetailModal } from "@/components/admin/OrderDetailModal";
import { EditOrderModal } from "@/components/admin/EditOrderModal";
import { WatchTutorialButton } from "@/components/admin/TutorialVideo";
import { shiprocketLogin, shiprocketCreateOrder, convertToShiprocketOrder, shiprocketGetPickupLocations } from "@/lib/shiprocket";
import { getShippingIntegrations } from "@/lib/shippingIntegrations";
import { bulkRefreshDelhiveryTracking, cancelDelhiveryShipment, createDelhiveryShipment, refreshDelhiveryTracking } from "@/lib/shippingShipments";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Order {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  delivery_address: string;
  delivery_landmark?: string;
  delivery_pincode?: string;
  delivery_latitude?: number;
  delivery_longitude?: number;
  delivery_time?: string;
  items: any;
  subtotal: number;
  delivery_charge: number;
  total: number;
  status: string;
  payment_method: string;
  payment_status?: string;
  payment_id?: string;
  gateway_order_id?: string;
  notes?: string;
  created_at: string;
  coupon_code?: string;
  discount_amount?: number;
  automatic_discount_id?: string;
  gst_enabled?: boolean;
  gstin?: string | null;
  gst_rate?: number | null;
  gst_price_includes_tax?: boolean;
  gst_show_on_summary?: boolean;
  taxable_amount?: number;
  gst_amount?: number;
  invoice_prefix?: string | null;
  invoice_number?: string | null;
  invoice_issued_at?: string | null;
  gst_snapshot?: any;
  awb_code?: string | null;
  courier_name?: string | null;
  shipping_status?: string | null;
  tracking_url?: string | null;
}

const Orders = () => {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [lastSync, setLastSync] = useState<Date>(new Date());
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [totalOrderCount, setTotalOrderCount] = useState<number>(0);
  const [viewLimit, setViewLimit] = useState<number | null>(null);
  const [planName, setPlanName] = useState<string>("");
  const [shiprocketConnected, setShiprocketConnected] = useState(false);
  const [shiprocketToken, setShiprocketToken] = useState<string | null>(null);
  const [delhiveryConnected, setDelhiveryConnected] = useState(false);
  const [pickupLocation, setPickupLocation] = useState<string>("");
  const [packageDefaults, setPackageDefaults] = useState({ length: 10, breadth: 10, height: 10, weight: 0.5 });
  const [shippingOrderId, setShippingOrderId] = useState<string | null>(null);
  const [shipModalOpen, setShipModalOpen] = useState(false);
  const [orderToShip, setOrderToShip] = useState<Order | null>(null);
  const [shippingPopupEnabled, setShippingPopupEnabled] = useState(false);
  const [doubleDiscountWarningDismissed, setDoubleDiscountWarningDismissed] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [bulkTrackingRefreshing, setBulkTrackingRefreshing] = useState(false);
  const [failedOrders, setFailedOrders] = useState<Order[]>([]);
  const hasConnectedShippingProvider = shiprocketConnected || delhiveryConnected;
  const shouldOpenShippingOptions = shippingPopupEnabled || hasConnectedShippingProvider;

  useEffect(() => {
    checkAuthAndLoadOrders();
  }, []);

  const checkAuthAndLoadOrders = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    
    if (!session) {
      navigate("/admin/login");
      return;
    }

    await loadOrders();
  };

  const loadOrders = async () => {
    try {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();

      if (!user) return;

      const { data: store } = await supabase
        .from("stores")
        .select("id, shiprocket_token, shiprocket_pickup_location, package_length, package_breadth, package_height, package_weight, shipping_popup_enabled")
        .eq("user_id", user.id)
        .single();

      if (!store) return;

      // Check shipping popup enabled setting
      setShippingPopupEnabled(store.shipping_popup_enabled || false);
      setShiprocketConnected(false);
      setShiprocketToken(null);
      setDelhiveryConnected(false);

      // Check Shiprocket connection
      if (store.shiprocket_token) {
        setShiprocketConnected(true);
        setShiprocketToken(store.shiprocket_token);

        // Get pickup location
        const locationsResult = await shiprocketGetPickupLocations(store.shiprocket_token);
        if (locationsResult.success && locationsResult.locations && locationsResult.locations.length > 0) {
          setPickupLocation(locationsResult.locations[0].pickup_location);
        }

        // Set package defaults
        if (store.package_length) setPackageDefaults(prev => ({ ...prev, length: store.package_length }));
        if (store.package_breadth) setPackageDefaults(prev => ({ ...prev, breadth: store.package_breadth }));
        if (store.package_height) setPackageDefaults(prev => ({ ...prev, height: store.package_height }));
        if (store.package_weight) setPackageDefaults(prev => ({ ...prev, weight: store.package_weight }));
      }

      try {
        const integrationsResult = await getShippingIntegrations(store.id);
        const delhivery = integrationsResult.integrations.find(
          (integration) =>
            integration.provider === "delhivery" &&
            integration.enabled &&
            integration.status === "connected"
        );
        setDelhiveryConnected(Boolean(delhivery));
      } catch (integrationError) {
        console.warn("Failed to load Delhivery integration:", integrationError);
      }

      // Get subscription and plan details to check view limit
      const { data: subscription } = await supabase
        .from("subscriptions")
        .select(`
          subscription_plans (
            name,
            orders_view_limit
          )
        `)
        .eq("user_id", user.id)
        .maybeSingle();

      // Determine the view limit (default to showing all if not set)
      let ordersViewLimit = null;
      if (subscription?.subscription_plans?.orders_view_limit) {
        const limit = subscription.subscription_plans.orders_view_limit;
        // 999999 represents unlimited
        ordersViewLimit = limit === 999999 ? null : limit;
      }

      // Store plan info in state
      setPlanName(subscription?.subscription_plans?.name || "");
      setViewLimit(ordersViewLimit);

      // Get total order count — includes in-progress ("Processing") payments so nothing is invisible
      const { count: totalCount } = await supabase
        .from("orders")
        .select("*", { count: "exact", head: true })
        .eq("store_id", store.id);

      setTotalOrderCount(totalCount || 0);

      // Fetch orders with limit if applicable
      // Strategy: Fetch OLDEST orders first (so Free plan only sees old orders)
      // Then REVERSE display order (so newest shows at top)
      let query = supabase
        .from("orders")
        .select("*")
        .eq("store_id", store.id)
        .order("created_at", { ascending: true }); // Get oldest first from DB

      // Apply limit if set
      if (ordersViewLimit !== null) {
        query = query.limit(ordersViewLimit);
      }

      const { data, error } = await query;

      if (error) throw error;

      // Reverse the array to show newest first in UI
      // Free Plan: Fetches #1, #2 → Displays #2, #1
      // Pro Plan: Fetches all → Displays newest to oldest
      const reversedData = (data || []).reverse();
      setOrders(reversedData);

      // Fetch failed payment attempts (last 7 days only — auto-cleaned after that).
      // Kept separate so they never pollute the main orders list or counts.
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      const { data: failedData } = await supabase
        .from('orders')
        .select('*')
        .eq('store_id', store.id)
        .eq('payment_status', 'failed')
        .gte('created_at', sevenDaysAgo.toISOString())
        .order('created_at', { ascending: false });
      setFailedOrders((failedData || []) as Order[]);

      setLastSync(new Date());
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const getFilteredOrders = () => {
    // Failed payment orders live in a separate state and are shown exclusively
    // when the payment_failed filter is active.
    let filtered = statusFilter === "payment_failed" ? failedOrders : orders;

    // Search filter
    if (searchTerm) {
      filtered = filtered.filter(
        (order) =>
          order.customer_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          order.customer_phone.includes(searchTerm) ||
          order.order_number.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    // Status filter — skip for payment_failed (already sourced from failedOrders)
    if (statusFilter !== "all" && statusFilter !== "payment_failed") {
      filtered = filtered.filter((order) => order.status === statusFilter);
    }

    // Date filter
    if (dateFilter !== "all") {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      
      filtered = filtered.filter((order) => {
        const orderDate = new Date(order.created_at);
        const orderDay = new Date(orderDate.getFullYear(), orderDate.getMonth(), orderDate.getDate());

        switch (dateFilter) {
          case "today":
            return orderDay.getTime() === today.getTime();
          case "yesterday":
            const yesterday = new Date(today);
            yesterday.setDate(yesterday.getDate() - 1);
            return orderDay.getTime() === yesterday.getTime();
          case "last7days":
            const last7Days = new Date(today);
            last7Days.setDate(last7Days.getDate() - 7);
            return orderDay >= last7Days;
          case "last30days":
            const last30Days = new Date(today);
            last30Days.setDate(last30Days.getDate() - 30);
            return orderDay >= last30Days;
          default:
            return true;
        }
      });
    }

    return filtered;
  };

  const getStatusBadge = (status: string) => {
    const statusConfig = {
      new: { label: "New", variant: "default" as const, icon: Clock },
      processing: { label: "Processing", variant: "secondary" as const, icon: Package },
      delivered: { label: "Delivered", variant: "default" as const, icon: CheckCircle2 },
      cancelled: { label: "Cancelled", variant: "destructive" as const, icon: XCircle },
    };

    const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.new;
    const Icon = config.icon;

    return (
      <Badge variant={config.variant} className="flex items-center gap-1">
        <Icon className="h-3 w-3" />
        {config.label}
      </Badge>
    );
  };

  const renderAwaitingPaymentBadge = (className = "") => (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger type="button" onClick={(e) => e.stopPropagation()} className={`inline-flex ${className}`}>
          <Badge className="flex items-center whitespace-nowrap bg-orange-500 text-white hover:bg-orange-500 cursor-default">
            <Clock className="h-3 w-3 mr-1 shrink-0" />
            Awaiting Payment
          </Badge>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-sm">
          The customer started an online payment, but we haven't received final confirmation yet. Please check your payment gateway dashboard to confirm whether the payment was received.
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );

  const getDiscountBadges = (order: Order) => {
    const hasCoupon = order.coupon_code && order.coupon_code.trim() !== "";
    const hasAutoDiscount = order.automatic_discount_id && order.automatic_discount_id.trim() !== "";

    if (!hasCoupon && !hasAutoDiscount) {
      return null;
    }

    return (
      <div className="flex gap-1 mb-1 -ml-1">
        {hasCoupon && (
          <Badge variant="outline" className="text-[10px] scale-75 origin-left bg-transparent border-purple-500 text-purple-900 dark:text-purple-300">
            {order.coupon_code}
          </Badge>
        )}
        {hasAutoDiscount && (
          <Badge variant="outline" className="text-[10px] scale-75 origin-left bg-transparent border-green-500 text-green-700 dark:text-green-400">
            Discount
          </Badge>
        )}
      </div>
    );
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const exportToExcel = (month: string, year: string) => {
    const monthOrders = orders.filter((order) => {
      const orderDate = new Date(order.created_at);
      const orderMonth = orderDate.toLocaleDateString("en-US", { month: "long" });
      const orderYear = orderDate.getFullYear().toString();
      return orderMonth === month && orderYear === year;
    });

    if (monthOrders.length === 0) {
      toast({
        title: "No Orders",
        description: `No orders found for ${month} ${year}`,
        variant: "destructive",
      });
      return;
    }

    const exportData = monthOrders.map((order) => ({
      "Order Number": order.order_number,
      "Date": formatDate(order.created_at),
      "Time": formatTime(order.created_at),
      "Customer Name": order.customer_name,
      "Phone": order.customer_phone,
      "Email": order.customer_email || "N/A",
      "Address": order.delivery_address,
      "Items Count": Array.isArray(order.items) ? order.items.length : 0,
      "Items": Array.isArray(order.items) 
        ? order.items.map((item: any) => `${item.name} (${item.quantity}x)`).join(", ")
        : "N/A",
      "Invoice Number": order.invoice_number || "N/A",
      "GSTIN": order.gstin || "N/A",
      "GST Rate": order.gst_rate != null ? `${order.gst_rate}%` : "N/A",
      "Taxable Amount": order.taxable_amount || 0,
      "GST Amount": order.gst_amount || 0,
      "Amount": order.total,
      "Payment Method": order.payment_method,
      "Status": order.status,
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `${month}_${year}`);
    XLSX.writeFile(wb, `Orders_${month}_${year}.xlsx`);

    toast({
      title: "Export Successful",
      description: `Downloaded ${monthOrders.length} orders for ${month} ${year}`,
    });
  };

  const getCurrentMonthYear = () => {
    const now = new Date();
    return {
      month: now.toLocaleDateString("en-US", { month: "long" }),
      year: now.getFullYear().toString(),
    };
  };

  const getPreviousMonthYear = () => {
    const now = new Date();
    now.setMonth(now.getMonth() - 1);
    return {
      month: now.toLocaleDateString("en-US", { month: "long" }),
      year: now.getFullYear().toString(),
    };
  };

  const handleViewOrder = (order: Order) => {
    setSelectedOrder(order);
    setViewModalOpen(true);
  };

  const handleEditOrder = (order: Order) => {
    setSelectedOrder(order);
    setEditModalOpen(true);
  };

  const handleUpdateOrder = async (orderId: string, updates: Partial<Order>) => {
    if (updatingOrderId === orderId) return; // guard: already in-flight for this order
    try {
      setUpdatingOrderId(orderId);
      const { data, error } = await supabase
        .from("orders")
        .update(updates)
        .eq("id", orderId)
        .select("id")
        .maybeSingle();

      if (error) throw error;

      if (!data) {
        toast({
          title: "Order Not Found",
          description: "This order no longer exists. It may have been deleted.",
          variant: "destructive",
        });
        loadOrders();
        return;
      }

      toast({
        title: "Success",
        description: "Order updated successfully",
      });
      loadOrders();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleShipClick = (order: Order) => {
    if (shouldOpenShippingOptions) {
      // Show modal with options
      setOrderToShip(order);
      setShipModalOpen(true);
    } else {
      // Direct action - mark as delivered
      handleMarkDelivered(order);
    }
  };

  const handleShipViaShiprocket = async () => {
    if (!orderToShip || !shiprocketToken) return;

    setShipModalOpen(false);
    setShippingOrderId(orderToShip.id);

    try {
      const shiprocketOrderData = convertToShiprocketOrder(orderToShip, pickupLocation, packageDefaults);
      const result = await shiprocketCreateOrder(shiprocketToken, shiprocketOrderData);

      if (result.success && result.data) {
        await supabase
          .from("orders")
          .update({
            shiprocket_order_id: result.data.order_id?.toString(),
            shiprocket_shipment_id: result.data.shipment_id?.toString(),
            status: "processing",
          })
          .eq("id", orderToShip.id);

        toast({
          title: "Order Created in Shiprocket",
          description: "Opening Shiprocket dashboard...",
        });

        window.open(`https://app.shiprocket.in/seller/orders/details/${result.data.order_id}`, "_blank");
        loadOrders();
      } else {
        toast({
          title: "Shiprocket Error",
          description: result.error || "Failed to create order in Shiprocket",
          variant: "destructive",
        });
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to ship order",
        variant: "destructive",
      });
    } finally {
      setShippingOrderId(null);
      setOrderToShip(null);
    }
  };

  const handleShipViaDelhivery = async () => {
    if (!orderToShip) return;

    setShipModalOpen(false);
    setShippingOrderId(orderToShip.id);

    try {
      const result = await createDelhiveryShipment(orderToShip.id);
      toast({
        title: result.reused ? "Delhivery Shipment Already Exists" : "Delhivery Shipment Created",
        description: result.shipment.awb ? `AWB: ${result.shipment.awb}` : "Shipment saved",
      });
      loadOrders();
    } catch (error: any) {
      toast({
        title: "Delhivery Error",
        description: error.message || "Failed to create Delhivery shipment",
        variant: "destructive",
      });
    } finally {
      setShippingOrderId(null);
      setOrderToShip(null);
    }
  };

  const handleRefreshDelhiveryTracking = async (order: Order) => {
    if (!order.awb_code) return;
    setShippingOrderId(order.id);

    try {
      const result = await refreshDelhiveryTracking(order.id);
      toast({
        title: result.cached ? "Tracking Recently Synced" : "Tracking Updated",
        description: `Delhivery status: ${result.shipment.status}`,
      });
      loadOrders();
    } catch (error: any) {
      toast({
        title: "Tracking Error",
        description: error.message || "Failed to refresh Delhivery tracking",
        variant: "destructive",
      });
    } finally {
      setShippingOrderId(null);
    }
  };

  const handleBulkRefreshDelhiveryTracking = async () => {
    if (!delhiveryConnected || bulkTrackingRefreshing) return;
    setBulkTrackingRefreshing(true);

    try {
      const result = await bulkRefreshDelhiveryTracking();
      toast({
        title: "Delhivery Tracking Refreshed",
        description: `Checked ${result.scanned} active shipments and updated ${result.updated}.`,
      });
      loadOrders();
    } catch (error: any) {
      toast({
        title: "Bulk Refresh Error",
        description: error.message || "Failed to refresh Delhivery tracking",
        variant: "destructive",
      });
    } finally {
      setBulkTrackingRefreshing(false);
    }
  };

  const canCancelDelhiveryShipment = (order: Order) => {
    if (order.courier_name !== "Delhivery" || !order.awb_code) return false;
    return ["manifested", "pickup_scheduled", "failed"].includes(order.shipping_status || "");
  };

  const handleCancelDelhiveryShipment = async (order: Order) => {
    if (!canCancelDelhiveryShipment(order)) return;
    setShippingOrderId(order.id);

    try {
      await cancelDelhiveryShipment(order.id, "Cancelled by store admin");
      toast({
        title: "Delhivery Shipment Cancelled",
        description: `AWB ${order.awb_code} has been cancelled`,
      });
      loadOrders();
    } catch (error: any) {
      toast({
        title: "Cancellation Error",
        description: error.message || "Failed to cancel Delhivery shipment",
        variant: "destructive",
      });
    } finally {
      setShippingOrderId(null);
    }
  };

  const handleManualDelivery = async () => {
    if (!orderToShip) return;
    setShipModalOpen(false);
    await handleMarkDelivered(orderToShip);
    setOrderToShip(null);
  };

  const handleMarkDelivered = async (order: Order) => {
    await handleUpdateOrder(order.id, { status: "delivered" });
  };

  const handleCancelOrder = async (order: Order) => {
    await handleUpdateOrder(order.id, { status: "cancelled" });
  };

  const getPaymentStatusColor = (paymentMethod: string) => {
    const isCOD = paymentMethod.toLowerCase() === "cod" || paymentMethod.toLowerCase() === "cash on delivery";
    return isCOD ? "text-red-600 dark:text-red-400" : "text-green-600 dark:text-green-400";
  };

  const getShippingBadge = (order: Order) => {
    if (!order.awb_code && !order.shipping_status) return null;

    return (
      <Badge variant="outline" className="w-fit text-[11px] capitalize">
        {order.courier_name || "Shipping"}: {(order.shipping_status || order.awb_code || "created").replace(/_/g, " ")}
      </Badge>
    );
  };

  // Check if there are orders with both coupon and auto discount applied
  const hasDoubleDiscountOrders = () => {
    return orders.some(order => {
      const hasCoupon = order.coupon_code && order.coupon_code.trim() !== "";
      const hasAutoDiscount = order.automatic_discount_id && order.automatic_discount_id.trim() !== "";
      const bothApplied = hasCoupon && hasAutoDiscount;
      const isActive = order.status !== 'cancelled' && order.status !== 'delivered';
      return bothApplied && isActive;
    });
  };

  // Handle dismiss warning
  const handleDismissDoubleDiscountWarning = () => {
    setDoubleDiscountWarningDismissed(true);
    localStorage.setItem('doubleDiscountWarningDismissed', 'true');
  };

  // Auto-reset warning when no problematic orders exist
  useEffect(() => {
    if (!hasDoubleDiscountOrders()) {
      setDoubleDiscountWarningDismissed(false);
      localStorage.removeItem('doubleDiscountWarningDismissed');
    } else {
      // Check localStorage on mount/update
      const dismissed = localStorage.getItem('doubleDiscountWarningDismissed');
      if (dismissed === 'true') {
        setDoubleDiscountWarningDismissed(true);
      }
    }
  }, [orders]);

  const filteredOrders = getFilteredOrders();
  const todayOrders = orders.filter((order) => {
    const today = new Date();
    const orderDate = new Date(order.created_at);
    return orderDate.toDateString() === today.toDateString();
  });

  return (
    <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-3xl font-bold">
              Orders Management
              {viewLimit !== null && totalOrderCount > 0 && (
                <span className="text-muted-foreground text-base sm:text-xl ml-2">
                  (Showing {Math.min(orders.length, viewLimit)} of {totalOrderCount})
                </span>
              )}
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">
              Track and manage customer orders (Auto-cleanup: Orders older than 2 months)
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <WatchTutorialButton video="order" size="sm" />
            <Button
              onClick={() => {
                const prev = getPreviousMonthYear();
                exportToExcel(prev.month, prev.year);
              }}
              variant="outline"
              size="sm"
            >
              <Download className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Export Previous Month</span>
            </Button>
            <Button
              onClick={() => {
                const curr = getCurrentMonthYear();
                exportToExcel(curr.month, curr.year);
              }}
              variant="outline"
              size="sm"
            >
              <Download className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Export Current Month</span>
            </Button>
            <Button onClick={loadOrders} variant="outline" size="sm">
              <RefreshCw className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            {delhiveryConnected && (
              <Button
                onClick={handleBulkRefreshDelhiveryTracking}
                variant="outline"
                size="sm"
                disabled={bulkTrackingRefreshing}
                title="Refresh active Delhivery shipments from the last 20 days"
              >
                {bulkTrackingRefreshing ? (
                  <Loader2 className="h-4 w-4 sm:mr-2 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4 sm:mr-2" />
                )}
                <span className="hidden sm:inline">Refresh Tracking</span>
              </Button>
            )}
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary/10 rounded-lg">
                <Package className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Total Orders</p>
                <p className="text-2xl font-bold">{orders.length}</p>
              </div>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-green-500/10 rounded-lg">
                <Clock className="h-6 w-6 text-green-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Today's Orders</p>
                <p className="text-2xl font-bold">{todayOrders.length}</p>
              </div>
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-500/10 rounded-lg">
                <CheckCircle2 className="h-6 w-6 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Last Sync</p>
                <p className="text-sm font-medium">
                  {lastSync.toLocaleTimeString("en-IN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </div>
            </div>
          </Card>
        </div>

        {/* Double Discount Warning Banner */}
        {hasDoubleDiscountOrders() && !doubleDiscountWarningDismissed && (
          <Alert className="border-yellow-500 bg-yellow-50 dark:bg-yellow-950">
            <AlertTriangle className="h-4 w-4 text-yellow-600" />
            <AlertDescription className="ml-2">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-yellow-900 dark:text-yellow-100">
                    ⚠️ Orders with Multiple Discounts Detected
                  </p>
                  <p className="text-sm text-yellow-800 dark:text-yellow-200 mt-1">
                    Some orders have both coupon and automatic discount applied. Please review these orders carefully before processing.
                  </p>
                </div>
                <Button
                  onClick={handleDismissDoubleDiscountWarning}
                  size="sm"
                  className="ml-4 flex-shrink-0"
                  variant="outline"
                >
                  Mark as Read
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {/* View Limit Warning Banner */}
        {viewLimit !== null && totalOrderCount > viewLimit && (
          <Alert className="border-amber-500 bg-amber-50 dark:bg-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <AlertDescription className="ml-2">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-amber-900 dark:text-amber-100">
                    {planName} Plan Limit
                  </p>
                  <p className="text-sm text-amber-800 dark:text-amber-200 mt-1">
                    You can only view {viewLimit} orders. {totalOrderCount - viewLimit} more {totalOrderCount - viewLimit === 1 ? 'order is' : 'orders are'} hidden.
                  </p>
                </div>
                <Button
                  onClick={() => navigate("/admin/subscription")}
                  size="sm"
                  className="ml-4 flex-shrink-0"
                >
                  <ArrowUpCircle className="h-4 w-4 mr-2" />
                  Upgrade to Pro
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        <Card className="p-6">
          <div className="flex flex-col md:flex-row gap-4 mb-6">
            <Input
              placeholder="Search by name, phone, or order number..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="flex-1"
            />
            
            <Select value={dateFilter} onValueChange={setDateFilter}>
              <SelectTrigger className="w-full md:w-[180px]">
                <SelectValue placeholder="Filter by date" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Time</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="yesterday">Yesterday</SelectItem>
                <SelectItem value="last7days">Last 7 Days</SelectItem>
                <SelectItem value="last30days">Last 30 Days</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full md:w-[180px]">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="new">New</SelectItem>
                <SelectItem value="processing">Processing</SelectItem>
                <SelectItem value="delivered">Delivered</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
                <SelectItem value="payment_failed">Payment Failed {failedOrders.length > 0 ? `(${failedOrders.length})` : ''}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {loading ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground">Loading orders...</p>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="text-center py-12">
              <Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
              <p className="text-muted-foreground">No orders found</p>
              {orders.length === 0 && <WatchTutorialButton video="order" className="mt-4" />}
            </div>
          ) : (
            <>
            {/* Mobile Cards — visible only on mobile */}
            <div className="sm:hidden space-y-3">
              {filteredOrders.map((order) => {
                const hasCoupon = order.coupon_code && order.coupon_code.trim() !== "";
                const hasAutoDiscount = order.automatic_discount_id && order.automatic_discount_id.trim() !== "";
                const bothApplied = hasCoupon && hasAutoDiscount;
                return (
                  <div
                    key={order.id}
                    className={`rounded-xl border border-border bg-card p-4 space-y-3 ${bothApplied ? "border-red-400 bg-red-50 dark:bg-red-950" : ""}`}
                  >
                    {/* Row 1: Order # + Amount */}
                    <div className="flex items-center justify-between">
                      <div className="flex flex-col gap-0.5">
                        {getDiscountBadges(order)}
                        <span className="font-semibold text-sm text-foreground">{order.order_number}</span>
                      </div>
                      <span className={`font-bold text-base ${(order.payment_status === 'failed' || order.payment_status === 'awaiting_payment') ? 'text-muted-foreground' : getPaymentStatusColor(order.payment_method)}`}>
                        {formatCurrency(order.total)}
                      </span>
                    </div>

                    {/* Row 2: Customer + Date */}
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-foreground">{order.customer_name}</span>
                      <span className="text-xs text-muted-foreground">{formatDate(order.created_at)}</span>
                    </div>

                    {/* Row 3: Items + Payment + Status */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Package className="h-3.5 w-3.5" />
                        <span>
                          {Array.isArray(order.items) ? order.items.length : 0} item{Array.isArray(order.items) && order.items.length !== 1 ? 's' : ''} • {order.payment_method.toUpperCase()}
                        </span>
                      </div>
                      {getShippingBadge(order)}
                      <div className="ml-auto">
                        {order.status === 'cancelled' || order.status === 'delivered'
                          ? getStatusBadge(order.status)
                          : order.payment_status === 'failed'
                            ? <Badge variant="destructive" className="flex items-center gap-1"><XCircle className="h-3 w-3" />Failed</Badge>
                            : order.payment_status === 'awaiting_payment'
                              ? renderAwaitingPaymentBadge()
                              : getStatusBadge(order.status)
                        }
                      </div>
                    </div>

                    {/* Row 4: Action Buttons */}
                    <div className="flex items-center gap-2 pt-1 border-t border-border">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleViewOrder(order)}
                        className="h-10 w-10 p-0"
                        title="View Details"
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleEditOrder(order)}
                        className="h-10 w-10 p-0"
                        title="Edit Order"
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      {order.status !== "delivered" && order.status !== "cancelled" && (
                        <Button
                          size="sm"
                          onClick={() => handleShipClick(order)}
                          className="h-10 flex-1 gap-2"
                          disabled={shippingOrderId === order.id || updatingOrderId === order.id}
                          title={shouldOpenShippingOptions ? "Ship Order" : "Mark as Delivered"}
                        >
                          {shippingOrderId === order.id || updatingOrderId === order.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Truck className="h-4 w-4" />
                          )}
                          Ship
                        </Button>
                      )}
                      {order.courier_name === "Delhivery" && order.awb_code && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRefreshDelhiveryTracking(order)}
                          className="h-10 w-10 p-0"
                          disabled={shippingOrderId === order.id}
                          title="Refresh Delhivery Tracking"
                        >
                          {shippingOrderId === order.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <RefreshCw className="h-4 w-4" />
                          )}
                        </Button>
                      )}
                      {canCancelDelhiveryShipment(order) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleCancelDelhiveryShipment(order)}
                          className="h-10 w-10 p-0 text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30"
                          disabled={shippingOrderId === order.id}
                          title="Cancel Delhivery Shipment"
                        >
                          {shippingOrderId === order.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Ban className="h-4 w-4" />
                          )}
                        </Button>
                      )}
                      {order.status !== "cancelled" && !canCancelDelhiveryShipment(order) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleCancelOrder(order)}
                          className="h-10 w-10 p-0 text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30"
                          disabled={updatingOrderId === order.id}
                          title="Cancel Order"
                        >
                          {updatingOrderId === order.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Ban className="h-4 w-4" />
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table — hidden on mobile */}
            <div className="hidden sm:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order #</TableHead>
                    <TableHead className="hidden sm:table-cell">Date & Time</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead className="hidden md:table-cell">Phone</TableHead>
                    <TableHead className="hidden md:table-cell">Items</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead className="hidden sm:table-cell">Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredOrders.map((order) => {
                    const hasCoupon = order.coupon_code && order.coupon_code.trim() !== "";
                    const hasAutoDiscount = order.automatic_discount_id && order.automatic_discount_id.trim() !== "";
                    const bothApplied = hasCoupon && hasAutoDiscount;
                    return (
                    <TableRow key={order.id} className={bothApplied ? "bg-red-100 dark:bg-red-950" : ""}>
                      <TableCell className="font-medium">
                        <div className="flex flex-col gap-0.5">
                          {getDiscountBadges(order)}
                          <span className="text-sm">{order.order_number}</span>
                          <span className="sm:hidden mt-1">
                            {order.status === 'cancelled' || order.status === 'delivered'
                              ? getStatusBadge(order.status)
                              : order.payment_status === 'failed'
                                ? <Badge variant="destructive" className="flex items-center gap-1 w-fit"><XCircle className="h-3 w-3" />Failed</Badge>
                                : order.payment_status === 'awaiting_payment'
                                  ? renderAwaitingPaymentBadge("w-fit")
                                  : getStatusBadge(order.status)
                            }
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <div className="text-sm">
                          <div>{formatDate(order.created_at)}</div>
                          <div className="text-muted-foreground">{formatTime(order.created_at)}</div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm">{order.customer_name}</span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">{order.customer_phone}</TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="text-sm">
                          {Array.isArray(order.items) ? order.items.length : 0} item{Array.isArray(order.items) && order.items.length !== 1 ? 's' : ''}
                        </div>
                      </TableCell>
                      <TableCell className={`font-medium text-sm ${(order.payment_status === 'failed' || order.payment_status === 'awaiting_payment') ? 'text-muted-foreground' : getPaymentStatusColor(order.payment_method)}`}>
                        {formatCurrency(order.total)}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <div className="flex flex-col gap-1">
                          {order.status === 'cancelled' || order.status === 'delivered'
                            ? getStatusBadge(order.status)
                            : order.payment_status === 'failed'
                              ? <Badge variant="destructive" className="flex items-center gap-1 w-fit"><XCircle className="h-3 w-3" />Failed</Badge>
                              : order.payment_status === 'awaiting_payment'
                                ? renderAwaitingPaymentBadge("w-fit")
                                : getStatusBadge(order.status)
                          }
                          {getShippingBadge(order)}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleViewOrder(order)}
                            title="View Details"
                            className="h-10 w-10 p-0"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleEditOrder(order)}
                            title="Edit Order"
                            className="h-10 w-10 p-0"
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          {order.status !== "delivered" && order.status !== "cancelled" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleShipClick(order)}
                              title={shouldOpenShippingOptions ? "Ship Order" : "Mark as Delivered"}
                              className="h-10 w-10 p-0 text-blue-600 hover:text-blue-700"
                              disabled={shippingOrderId === order.id || updatingOrderId === order.id}
                            >
                              {shippingOrderId === order.id || updatingOrderId === order.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Truck className="h-4 w-4" />
                              )}
                            </Button>
                          )}
                          {order.courier_name === "Delhivery" && order.awb_code && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRefreshDelhiveryTracking(order)}
                              title="Refresh Delhivery Tracking"
                              className="h-10 w-10 p-0 text-blue-600 hover:text-blue-700"
                              disabled={shippingOrderId === order.id}
                            >
                              {shippingOrderId === order.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <RefreshCw className="h-4 w-4" />
                              )}
                            </Button>
                          )}
                          {canCancelDelhiveryShipment(order) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCancelDelhiveryShipment(order)}
                              title="Cancel Delhivery Shipment"
                              className="h-10 w-10 p-0 text-destructive hover:text-destructive"
                              disabled={shippingOrderId === order.id}
                            >
                              {shippingOrderId === order.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Ban className="h-4 w-4" />
                              )}
                            </Button>
                          )}
                          {order.status !== "cancelled" && !canCancelDelhiveryShipment(order) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCancelOrder(order)}
                              title="Cancel Order"
                              className="h-10 w-10 p-0 text-destructive hover:text-destructive"
                              disabled={updatingOrderId === order.id}
                            >
                              {updatingOrderId === order.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Ban className="h-4 w-4" />
                              )}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            </>
          )}

          {filteredOrders.length > 0 && (
            <div className="mt-4 text-sm text-muted-foreground text-center">
              Showing {filteredOrders.length} order{filteredOrders.length !== 1 ? 's' : ''}
            </div>
          )}
        </Card>

        {/* Modals */}
        <OrderDetailModal
          order={selectedOrder}
          open={viewModalOpen}
          onClose={() => setViewModalOpen(false)}
        />
        <EditOrderModal
          order={selectedOrder}
          open={editModalOpen}
          onClose={() => setEditModalOpen(false)}
          onSave={handleUpdateOrder}
        />

        {/* Ship Order Modal */}
        <Dialog open={shipModalOpen} onOpenChange={setShipModalOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Truck className="h-5 w-5" />
                Ship Order
              </DialogTitle>
              <DialogDescription>
                {orderToShip && (
                  <span>Order #{orderToShip.order_number} • {orderToShip.customer_name}</span>
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 py-4">
              {shiprocketConnected && (
                <Button
                  onClick={handleShipViaShiprocket}
                  className="w-full h-14 justify-start gap-4 border-primary"
                  variant="outline"
                >
                  <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900">
                    <Truck className="h-5 w-5 text-blue-600" />
                  </div>
                  <div className="text-left">
                    <div className="font-medium">Ship via Shiprocket</div>
                    <div className="text-xs text-muted-foreground">Create shipment with courier partner</div>
                  </div>
                </Button>
              )}
              {delhiveryConnected && (
                <Button
                  onClick={handleShipViaDelhivery}
                  className="w-full h-14 justify-start gap-4 border-primary"
                  variant="outline"
                >
                  <div className="p-2 rounded-lg bg-sky-100 dark:bg-sky-900">
                    <Truck className="h-5 w-5 text-sky-600" />
                  </div>
                  <div className="text-left">
                    <div className="font-medium">Ship via Delhivery</div>
                    <div className="text-xs text-muted-foreground">Create AWB and save tracking in admin</div>
                  </div>
                </Button>
              )}
              <Button
                onClick={handleManualDelivery}
                className="w-full h-14 justify-start gap-4 border-primary"
                variant="outline"
              >
                <div className="p-2 rounded-lg bg-green-100 dark:bg-green-900">
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                </div>
                <div className="text-left">
                  <div className="font-medium">Manual Delivery</div>
                  <div className="text-xs text-muted-foreground">Mark as delivered (self-delivery)</div>
                </div>
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
  );
};

export default Orders;
