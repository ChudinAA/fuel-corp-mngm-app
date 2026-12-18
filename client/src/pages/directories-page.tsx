
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MapPin, Building2, Car, Container, User, DollarSign, Plane, FileText, Package, Percent } from "lucide-react";
import { BasesTab } from "./directories/bases-tab";
import { GenericLogisticsTab } from "./directories/generic-logistics-tab";
import { ExchangeRatesTab } from "./directories/exchange-rates-tab";
import { AviationTab } from "./directories/aviation-tab";
import { ContractsTab } from "./directories/contracts-tab";
import { NomenclatureTab } from "./directories/nomenclature-tab";
import { VatRatesTab } from "./directories/vat-rates-tab";

export default function DirectoriesPage() {
  const [location] = useLocation();
  const [activeTab, setActiveTab] = useState<string>("bases");

  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get("tab");
    if (requestedTab) setActiveTab(requestedTab);
  }, [location]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Справочники</h1>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex-wrap h-auto gap-1">
          <TabsTrigger value="bases" className="flex items-center gap-2">
            <MapPin className="h-4 w-4" />
            Базисы
          </TabsTrigger>
          <TabsTrigger value="delivery_locations" className="flex items-center gap-2">
            <MapPin className="h-4 w-4" />
            Места доставки
          </TabsTrigger>
          <TabsTrigger value="carriers" className="flex items-center gap-2">
            <Building2 className="h-4 w-4" />
            Перевозчики
          </TabsTrigger>
          <TabsTrigger value="drivers" className="flex items-center gap-2">
            <User className="h-4 w-4" />
            Водители
          </TabsTrigger>
          <TabsTrigger value="vehicles" className="flex items-center gap-2">
            <Car className="h-4 w-4" />
            Транспорт
          </TabsTrigger>
          <TabsTrigger value="trailers" className="flex items-center gap-2">
            <Container className="h-4 w-4" />
            Прицепы
          </TabsTrigger>
          <TabsTrigger value="exchange_rates" className="flex items-center gap-2">
            <DollarSign className="h-4 w-4" />
            Курсы валют
          </TabsTrigger>
          <TabsTrigger value="aviation" className="flex items-center gap-2">
            <Plane className="h-4 w-4" />
            Авиация
          </TabsTrigger>
          <TabsTrigger value="contracts" className="flex items-center gap-2">
            <FileText className="h-4 w-4" />
            Договоры
          </TabsTrigger>
          <TabsTrigger value="nomenclature" className="flex items-center gap-2">
            <Package className="h-4 w-4" />
            Номенклатура
          </TabsTrigger>
          <TabsTrigger value="vat_rates" className="flex items-center gap-2">
            <Percent className="h-4 w-4" />
            Ставки НДС
          </TabsTrigger>
        </TabsList>

        <TabsContent value="bases">
          <BasesTab />
        </TabsContent>

        <TabsContent value="delivery_locations">
          <GenericLogisticsTab 
            type="delivery_location" 
            title="Места доставки"
            icon={MapPin}
          />
        </TabsContent>

        <TabsContent value="carriers">
          <GenericLogisticsTab 
            type="carrier" 
            title="Перевозчики"
            icon={Building2}
          />
        </TabsContent>

        <TabsContent value="drivers">
          <GenericLogisticsTab 
            type="driver" 
            title="Водители"
            icon={User}
          />
        </TabsContent>

        <TabsContent value="vehicles">
          <GenericLogisticsTab 
            type="vehicle" 
            title="Транспорт"
            icon={Car}
          />
        </TabsContent>

        <TabsContent value="trailers">
          <GenericLogisticsTab 
            type="trailer" 
            title="Прицепы"
            icon={Container}
          />
        </TabsContent>

        <TabsContent value="exchange_rates">
          <ExchangeRatesTab />
        </TabsContent>

        <TabsContent value="aviation">
          <AviationTab />
        </TabsContent>
        <TabsContent value="contracts">
          <ContractsTab />
        </TabsContent>
        <TabsContent value="nomenclature">
          <NomenclatureTab />
        </TabsContent>
        <TabsContent value="vat_rates">
          <VatRatesTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
