declare module "zipcodes" {
  type ZipInfo = { zip: string; latitude: number; longitude: number; city: string; state: string; country: string };
  const z: {
    lookup(zip: string | number): ZipInfo | undefined;
    lookupByName(city: string, state: string): ZipInfo[];
  };
  export default z;
}
